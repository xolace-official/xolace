import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
	action,
	env,
	internalMutation,
	internalQuery,
	mutation,
	query,
} from "./_generated/server";
import { hashOf, mint } from "./chat/previewCredential";
import { noteQuoteOpened } from "./dailyQuotes/opened";
import { eventToAskAbout } from "./jobs/gentleReturnEvent";
import { requireAuth } from "./lib/auth";
import { updateNotificationPrefs } from "./lib/notificationPrefs";
import { reconcilePushDevice } from "./lib/pushDevices";
import {
	deletePushDevice,
	finishRetiringPushDevice,
	MAX_DEVICES_PER_PROFILE,
	profilePushDevices,
	prunePushDeviceHistory,
	pushNotifications,
} from "./lib/pushNotifications";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { pushPlatformValidator } from "./lib/validators";
import { openMemory, readUnderstandings } from "./memory/gate";
import { openEscalationCard } from "./outreach/escalationHold";
import type { OutreachIntent } from "./outreach/validators";
import { streakState } from "./streaks/state";

const notificationLogDocValidator = v.object({
	_creationTime: v.number(),
	_id: v.id("notification_log"),
	content: v.string(),
	createdAt: v.number(),
	delivered: v.boolean(),
	emotionalProfileId: v.id("emotional_profiles"),
	generatedBy: v.optional(
		v.union(
			v.literal("haiku_personalized"),
			v.literal("template_cold_start"),
			v.literal("template_fallback")
		)
	),
	landed: v.optional(
		v.union(
			v.literal("felt_right"),
			v.literal("too_much"),
			v.literal("not_enough")
		)
	),
	outreachId: v.optional(v.id("outreach")),
	patternContextUsed: v.optional(v.boolean()),
	reachUsed: v.optional(
		v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
	),
	resultedInSession: v.optional(v.boolean()),
	scheduledFor: v.number(),
	sentAt: v.optional(v.number()),
	suppressedReason: v.optional(
		v.union(
			v.literal("rate_limit"),
			v.literal("user_inactive"),
			v.literal("escalation_active")
		)
	),
	triggerReason: v.string(),
	type: v.union(
		v.literal("gentle_return"),
		v.literal("pattern_nudge"),
		v.literal("milestone"),
		v.literal("affirmation"),
		v.literal("follow_up"),
		v.literal("kindling_ready"),
		v.literal("streak_milestone"),
		v.literal("domain_unlock"),
		v.literal("achievement"),
		v.literal("daily_quote")
	),
});

const LEGACY_TYPE_INTENT: Record<
	Exclude<Doc<"notification_log">["type"], "streak_milestone" | "daily_quote">,
	OutreachIntent
> = {
	achievement: "achievement",
	affirmation: "gentle_return",
	domain_unlock: "domain_unlock",
	follow_up: "nudge",
	gentle_return: "gentle_return",
	kindling_ready: "kindling_ready",
	milestone: "milestone",
	pattern_nudge: "pattern_nudge",
};

/**
 * @deprecated Callers reach out through `outreach.enqueue` (#760, #764).
 * Kept, with its validator, for calls scheduled before the push cutover:
 * scheduled functions run the current code with the args they were given.
 */
// DEPRECATED(remove-after: backend deploys after #764 have drained every
// `schedule` call scheduled before it; internal, so no app version gates it):
// use `internal.outreach.enqueue.enqueue`.
export const schedule = internalMutation({
	args: {
		content: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		followUpTier: v.optional(
			v.union(v.literal("acute"), v.literal("elevated"), v.literal("standard"))
		),
		generatedBy: v.optional(
			v.union(
				v.literal("haiku_personalized"),
				v.literal("template_cold_start"),
				v.literal("template_fallback")
			)
		),
		patternContextUsed: v.optional(v.boolean()),
		reachUsed: v.optional(
			v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
		),
		scheduledFor: v.number(),
		title: v.optional(v.string()),
		triggerReason: v.string(),
		type: v.union(
			v.literal("gentle_return"),
			v.literal("pattern_nudge"),
			v.literal("milestone"),
			v.literal("affirmation"),
			v.literal("follow_up"),
			v.literal("kindling_ready"),
			v.literal("streak_milestone"),
			v.literal("domain_unlock"),
			v.literal("achievement")
		),
	},
	handler: async (ctx, args) => {
		if (args.type === "streak_milestone") {
			return null;
		}
		const affirmation = args.type === "affirmation";
		const intent = LEGACY_TYPE_INTENT[args.type];
		const escalationCard =
			intent === "nudge" && args.followUpTier === "acute"
				? await openEscalationCard(ctx, args.emotionalProfileId, Date.now())
				: null;
		await ctx.runMutation(internal.outreach.enqueue.enqueue, {
			content: {
				body: args.content,
				...(args.title !== undefined && { title: args.title }),
			},
			emotionalProfileId: args.emotionalProfileId,
			intent,
			provenance: {
				triggerReason: args.triggerReason,
				...(affirmation && { affirmation: true }),
				...(args.generatedBy && { generatedBy: args.generatedBy }),
				...(args.patternContextUsed !== undefined && {
					patternContextUsed: args.patternContextUsed,
				}),
				...(args.reachUsed && { reachUsed: args.reachUsed }),
			},
			...(intent === "nudge" &&
				args.followUpTier && { tier: args.followUpTier }),
			...(escalationCard && { followUpId: escalationCard._id }),
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Register an Expo push token for the authenticated device.
 */
export const registerToken = mutation({
	args: {
		/** Only a build with Chat v1 in it says this: it is what its pushes go by (ADR 0019). */
		appVersion: v.optional(v.string()),
		/**
		 * `false`: register this device and change no preference. Absent keeps
		 * the first-grant auto-enable below, which shipped builds rely on.
		 */
		autoEnable: v.optional(v.boolean()),
		/** This build draws a `kitItem` on a check-in's next step (#1252). */
		canShowKitItem: v.optional(v.literal(true)),
		/** This build's own push code shows a chat message (Android, `chat/push.ts`). */
		canShowMessages: v.optional(v.literal(true)),
		platform: v.optional(pushPlatformValidator),
		pushToken: v.string(),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		// the component does not deduplicate by token — two profiles holding
		// one token means two pushes to one phone.
		const rowsForToken = await ctx.db
			.query("push_devices")
			.withIndex("by_token", (q) => q.eq("expoPushToken", args.pushToken))
			.take(MAX_DEVICES_PER_PROFILE);

		const { keepId, deleteIds } = reconcilePushDevice(
			rowsForToken,
			profile._id
		);

		for (const staleId of deleteIds) {
			await deletePushDevice(ctx, staleId);
		}

		const now = Date.now();
		let deviceId = keepId;
		const wasRetiring = rowsForToken.some(
			(row) => row._id === keepId && row.retiringSince !== undefined
		);
		if (deviceId) {
			await ctx.db.patch("push_devices", deviceId, {
				appVersion: args.appVersion,
				// The app sets its own number as it opens.
				badge: undefined,
				canShowKitItem: args.canShowKitItem,
				canShowMessages: args.canShowMessages,
				lastRegisteredAt: now,
				platform: args.platform,
				// A build from before Chat v1 would leave it behind on the phone.
				...(args.appVersion === undefined && {
					previewCredentialHash: undefined,
				}),
				retiringSince: undefined,
			});
		} else {
			deviceId = await ctx.db.insert("push_devices", {
				appVersion: args.appVersion,
				...(args.canShowKitItem && { canShowKitItem: true as const }),
				...(args.canShowMessages && { canShowMessages: true as const }),
				emotionalProfileId: profile._id,
				expoPushToken: args.pushToken,
				lastRegisteredAt: now,
				platform: args.platform,
			});
		}

		await pushNotifications.recordToken(ctx, {
			pushToken: args.pushToken,
			userId: deviceId,
		});
		if (wasRetiring) {
			await pushNotifications.unpauseNotificationsForUser(ctx, {
				userId: deviceId,
			});
		}

		// the component never prunes that history on its own, so every title
		// and body we have ever sent is sitting in it.
		await prunePushDeviceHistory(ctx, deviceId);

		// the component never exposes the token it stored, so there is nothing
		// to match on.
		await pushNotifications.removeToken(ctx, { userId: profile._id });

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		if (
			args.autoEnable !== false &&
			preferences &&
			!preferences.notifications.enabled
		) {
			await updateNotificationPrefs(ctx, profile._id, {
				chat: true,
				enabled: true,
				gentleReturn: true,
				milestone: true,
				patternNudge: true,
				reach: preferences.notifications.reach ?? "warm",
			});
		}

		return null;
	},
	returns: v.null(),
});

/**
 * What this phone's push code shows for itself, since it can't sign in: a new one each time, which
 * takes the last one's place and is never told again (`chat/previewCredential.ts`). Null when the
 * phone isn't registered to the caller, or has no Chat v1 in it. An action, as `mint` says.
 */
export const issuePreviewCredential = action({
	args: { pushToken: v.string() },
	handler: async (
		ctx,
		{ pushToken }
	): Promise<{ credential: string; url: string } | null> => {
		const credential = mint();
		const isKept: boolean = await ctx.runMutation(
			internal.chat.previewCredential.keep,
			{ hash: await hashOf(credential), pushToken }
		);
		return isKept ? { credential, url: env.CONVEX_SITE_URL } : null;
	},
	returns: v.union(
		v.null(),
		v.object({
			credential: v.string(),
			/** Where its routes are (`chat/pushRoutes.ts`): it is only good there. */
			url: v.string(),
		})
	),
});

/**
 * Unregister a push token for the authenticated user. Scoped to the calling
 * device. The account-wide "off" is the preference, not the token.
 */
export const removeToken = mutation({
	args: {
		// DEPRECATED(remove-after: app >= 1.9.0): absent pushToken means "remove
		// every device for this profile". Old store clients call removeToken({})
		// with no argument, and that is what the master switch meant to them —
		// identical behavior for a single-device user. Require the token once no
		// store-published client omits it.
		pushToken: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const devices = await profilePushDevices(ctx, profile._id);

		const targets = args.pushToken
			? devices.filter((device) => device.expoPushToken === args.pushToken)
			: devices;

		for (const device of targets) {
			await deletePushDevice(ctx, device._id);
		}

		if (targets.length === devices.length) {
			await pushNotifications.removeToken(ctx, { userId: profile._id });
		}

		return null;
	},
	returns: v.null(),
});

/**
 * Mark a notification as having resulted in a session.
 */
export const markResultedInSession = mutation({
	args: {
		logId: v.id("notification_log"),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const log = await ctx.db.get("notification_log", args.logId);
		if (!log) {
			return null;
		}

		if (log.emotionalProfileId !== profile._id) {
			return null;
		}

		await ctx.db.patch("notification_log", args.logId, {
			resultedInSession: true,
		});
		if (log.outreachId) {
			await ctx.db.patch("outreach", log.outreachId, {
				resultedInSession: true,
			});
			const outreach = await ctx.db.get("outreach", log.outreachId);
			const quote =
				outreach?.moment?.kind === "daily_quote"
					? await ctx.db.get("daily_quotes", outreach.moment.quoteId)
					: null;
			if (quote) {
				await noteQuoteOpened(ctx, quote);
			}
		}
		return null;
	},
	returns: v.null(),
});

export const retirePushDevice = internalMutation({
	args: { deviceId: v.id("push_devices") },
	handler: async (ctx, args) => {
		await finishRetiringPushDevice(ctx, args.deviceId);
		return null;
	},
	returns: v.null(),
});

export const markDelivered = internalMutation({
	args: {
		notificationId: v.id("notification_log"),
	},
	handler: async (ctx, args) => {
		await ctx.db.patch("notification_log", args.notificationId, {
			delivered: true,
			sentAt: Date.now(),
		});
	},
});

/**
 * Record user feedback on a notification's emotional landing.
 * Ownership-gated: only the receiving profile can record feedback.
 *
 * @deprecated Only the old session end's "What landed?" card called it; the redesigned session end shows no card.
 */
// DEPRECATED(remove-after: app >= first version with the redesigned session end (S3)): Only the old session end's "What landed?" card called it; the redesigned session end shows no card.
export const recordLandedPublic = mutation({
	args: {
		landed: v.union(
			v.literal("felt_right"),
			v.literal("too_much"),
			v.literal("not_enough")
		),
		notificationId: v.id("notification_log"),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const log = await ctx.db.get("notification_log", args.notificationId);
		if (!log || log.emotionalProfileId !== profile._id) {
			return null;
		}
		await ctx.db.patch("notification_log", args.notificationId, {
			landed: args.landed,
		});
		return null;
	},
	returns: v.null(),
});

export const loadGenerationContext = internalQuery({
	args: {
		askAboutEvent: v.optional(v.boolean()),
		emotionalProfileId: v.id("emotional_profiles"),
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			return null;
		}

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.unique();

		const recentSessions = await ctx.db
			.query("sessions")
			.withIndex("by_profile_state", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("state", "completed")
			)
			.order("desc")
			.take(1);
		const lastSession = recentSessions[0] ?? null;

		const { access } = await openMemory(
			ctx,
			args.emotionalProfileId,
			"notification",
			clientNow(args.now)
		);
		const recentMetadata = await readUnderstandings(ctx, access, 3);

		const recentOutreach = await ctx.db
			.query("outreach")
			.withIndex("by_profile_created", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.order("desc")
			.take(5);

		const tagFrequency: Record<string, number> = {};
		for (const meta of recentMetadata) {
			for (const tag of meta.userLanguageTags) {
				tagFrequency[tag] = (tagFrequency[tag] ?? 0) + 1;
			}
		}
		const userLanguageTags = Object.entries(tagFrequency)
			.sort((a, b) => b[1] - a[1])
			.slice(0, 3)
			.map(([tag]) => tag);

		return {
			lastSession,
			passedEvent: args.askAboutEvent
				? await eventToAskAbout(ctx, access, clientNow(args.now))
				: null,
			preferences,
			profile: {
				...profile,
				currentStreak: (await streakState(ctx, profile, clientNow(args.now)))
					.streak,
			},
			recentNotificationContent: recentOutreach.map((o) => o.content.body),
			userLanguageTags,
		};
	},
});

/**
 * List recent notifications for the current user's profile.
 * @deprecated No current client calls it: the settings notification log is gone.
 */
// DEPRECATED(remove-after: app >= first version without the settings notification log): old
// builds still read it.
export const list = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);

		return await ctx.db
			.query("notification_log")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.order("desc")
			.take(20);
	},
	returns: v.array(notificationLogDocValidator),
});

/**
 * Return the most recent delivered notification for the current user's profile,
 * or null if none exist.
 *
 * @deprecated Only the old session end's "What landed?" card read it; the redesigned session end shows no card.
 */
// DEPRECATED(remove-after: app >= first version with the redesigned session end (S3)): Only the old session end's "What landed?" card read it; the redesigned session end shows no card.
export const lastDelivered = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);

		const latest = await ctx.db
			.query("notification_log")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.order("desc")
			.first();

		if (!latest?.sentAt) {
			return null;
		}
		return latest;
	},
	returns: v.union(notificationLogDocValidator, v.null()),
});
