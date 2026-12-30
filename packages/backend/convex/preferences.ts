import { type ObjectType, v } from "convex/values";
import {
	internalQuery,
	type MutationCtx,
	mutation,
	query,
} from "./_generated/server";
import {
	dailyQuoteChoiceValidator,
	dailyQuoteSettingValidator,
} from "./dailyQuotes/validators";
import { embedReworded } from "./kits/edits";
import { requireAuth } from "./lib/auth";
import { updateNotificationPrefs } from "./lib/notificationPrefs";
import { hasPremium, requirePremium } from "./lib/premium";
import { validateSpaceName } from "./lib/spaceName";
import {
	chatPreviewsValidator,
	dataRetentionPreferenceValidator,
	mirrorToneValidator,
	motionPreferenceValidator,
	preferencesDocValidator,
} from "./lib/validators";
import {
	talkDirectnessValidator,
	talkLookValidator,
	talkPaceValidator,
	talkViewValidator,
	voiceSlugValidator,
} from "./lib/voices";
import { purgeMemoryOff } from "./memory/purge";
import { outreachChannelValidator } from "./outreach/validators";

/**
 * Get the user's quote preferences (themes, notification settings).
 * Returns null if the user hasn't set up quotes preferences yet.
 */
export const getQuotePreferences = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();
		return prefs?.quotes ?? null;
	},
	returns: v.union(
		v.null(),
		v.object({
			notificationEnabled: v.boolean(),
			notificationTime: v.optional(v.string()),
			shownQuoteIds: v.array(v.id("quotes")),
			themes: v.array(v.string()),
		})
	),
});

/** Save quote preferences (themes + notification settings). */
export const updateQuotePreferences = mutation({
	args: {
		/**
		 * @deprecated The daily quote is a server push now (B19):
		 * `notifications.dailyQuote`, set through `update`'s
		 * `notificationDailyQuote`.
		 */
		// DEPRECATED(remove-after: app >= first version with the daily quote push, B19): kept for builds that still schedule the on-device reminders; `dailyQuotes/pushSettings.adoptLegacyReminders` carries the value over once.
		notificationEnabled: v.boolean(),
		/** @deprecated See `notificationEnabled`. */
		notificationTime: v.optional(v.string()),
		themes: v.array(v.string()),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		if (!prefs) {
			throw new Error("Preferences not found");
		}

		const existing = prefs.quotes;
		await ctx.db.patch("preferences", prefs._id, {
			quotes: {
				notificationEnabled: args.notificationEnabled,
				notificationTime: args.notificationTime,
				shownQuoteIds: existing?.shownQuoteIds ?? [],
				themes: args.themes,
			},
		});

		return null;
	},
	returns: v.null(),
});

/**
 * Fetch preferences for the current user's profile.
 */
export const get = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		if (!preferences) {
			throw new Error("Preferences not found");
		}

		return preferences;
	},
	returns: preferencesDocValidator,
});

/** Whether the user has "share by default" enabled. */
export const getContributeByDefault = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		return preferences?.contributeByDefault ?? false;
	},
	returns: v.boolean(),
});

const updateArgs = {
	colorTheme: v.optional(v.string()),
	contributeByDefault: v.optional(v.boolean()),
	dataRetentionPreference: v.optional(dataRetentionPreferenceValidator),
	mirrorTone: v.optional(mirrorToneValidator),
	motionPreference: v.optional(motionPreferenceValidator),
	/** What a chat push says: by itself, so an older build's switches never reset it. */
	notificationChatPreviews: v.optional(chatPreviewsValidator),
	/** The daily quote push: on or off, and when. Clears a backoff pause. */
	notificationDailyQuote: v.optional(dailyQuoteChoiceValidator),
	notificationQuietWindow: v.optional(
		v.union(
			v.object({ dontReachAfter: v.number(), dontReachBefore: v.number() }),
			v.null()
		)
	),
	notificationReach: v.optional(
		v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
	),
	notifications: v.optional(
		v.object({
			achievement: v.optional(v.boolean()),
			channelOrder: v.optional(v.array(outreachChannelValidator)),
			chat: v.optional(v.boolean()),
			/** Ignored: a build that sends back all it got may have an older one. */
			chatPreviews: v.optional(chatPreviewsValidator),
			dailyQuote: v.optional(dailyQuoteSettingValidator),
			enabled: v.boolean(),
			gentleReturn: v.boolean(),
			gifts: v.optional(v.boolean()),
			letters: v.optional(v.boolean()),
			milestone: v.boolean(),
			patternNudge: v.boolean(),
			pieces: v.optional(v.boolean()),
			quietWindow: v.optional(
				v.object({ dontReachAfter: v.number(), dontReachBefore: v.number() })
			),
			reach: v.optional(
				v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
			),
			// DEPRECATED(remove-after: data): value ignored since badge pushes
			// replaced the streak-milestone push (#700); see DEPRECATIONS.md.
			streakMilestone: v.optional(v.boolean()),
			timezone: v.optional(v.string()),
		})
	),
	notificationTimezone: v.optional(v.string()),
	personalMemoryEnabled: v.optional(v.boolean()),
	preferredInputType: v.optional(
		v.union(v.literal("text"), v.literal("voice"))
	),
	reducedMotion: v.optional(v.boolean()),
	registerComplaint: v.optional(v.boolean()),
	spaceName: v.optional(v.union(v.string(), v.null())),
	spaceNamePromptDismissed: v.optional(v.boolean()),
	suggestFromKits: v.optional(v.boolean()),
	talkDirectness: v.optional(v.union(talkDirectnessValidator, v.null())),
	talkLook: v.optional(talkLookValidator),
	talkPace: v.optional(talkPaceValidator),
	talkView: v.optional(talkViewValidator),
	talkVoice: v.optional(v.union(voiceSlugValidator, v.null())),
	theme: v.optional(
		v.union(v.literal("light"), v.literal("dark"), v.literal("system"))
	),
	voice: v.optional(v.union(voiceSlugValidator, v.null())),
};

export async function updatePreferences(
	ctx: MutationCtx,
	args: ObjectType<typeof updateArgs>
): Promise<null> {
	const { profile } = await requireAuth(ctx);

	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
		.unique();

	if (!preferences) {
		throw new Error("Preferences not found");
	}

	if (args.mirrorTone === "witnessed") {
		await requirePremium(ctx, profile, "witnessed mirror tone");
	}

	if (args.voice !== null && args.voice !== undefined) {
		await requirePremium(ctx, profile, "custom voice");
	}

	const patch: Record<string, unknown> = {};
	if (args.theme !== undefined) {
		patch.theme = args.theme;
	}
	if (args.motionPreference !== undefined) {
		patch.motionPreference = args.motionPreference;
		patch.reducedMotion = args.motionPreference === "reduced";
	} else if (args.reducedMotion !== undefined) {
		patch.reducedMotion = args.reducedMotion;
		patch.motionPreference = args.reducedMotion ? "reduced" : "system";
	}

	if (args.mirrorTone !== undefined) {
		patch.mirrorTone = args.mirrorTone;
	}

	const changedTone =
		args.mirrorTone !== undefined && args.mirrorTone !== preferences.mirrorTone;
	if (
		!preferences.registerComplaint &&
		(changedTone || args.registerComplaint)
	) {
		patch.registerComplaint = true;
	}
	if (args.contributeByDefault !== undefined) {
		patch.contributeByDefault = args.contributeByDefault;
	}
	const memoryTurnedOff =
		args.personalMemoryEnabled === false &&
		preferences.personalMemoryEnabled !== false;
	if (args.personalMemoryEnabled !== undefined) {
		patch.personalMemoryEnabled = args.personalMemoryEnabled;
	}
	const memoryTurnedOn =
		args.personalMemoryEnabled === true &&
		preferences.personalMemoryEnabled === false;
	if (memoryTurnedOn) {
		patch.personalMemoryResumedAt = Date.now();
	}
	if (memoryTurnedOff || memoryTurnedOn) {
		patch.personalMemoryGeneration =
			(preferences.personalMemoryGeneration ?? 0) + 1;
	}
	if (args.dataRetentionPreference !== undefined) {
		patch.dataRetentionPreference = args.dataRetentionPreference;
	}
	if (args.preferredInputType !== undefined) {
		patch.preferredInputType = args.preferredInputType;
	}
	if (args.colorTheme !== undefined) {
		patch.colorTheme = args.colorTheme;
	}
	if (args.spaceName !== undefined) {
		if (args.spaceName === null) {
			patch.spaceName = undefined;
		} else {
			const result = validateSpaceName(args.spaceName);
			if (!result.ok) {
				throw new Error(result.message);
			}
			patch.spaceName = result.trimmed;
		}
	}
	if (args.spaceNamePromptDismissed !== undefined) {
		patch.spaceNamePromptDismissed = args.spaceNamePromptDismissed;
	}
	if (args.suggestFromKits !== undefined) {
		patch.suggestFromKits = args.suggestFromKits;
	}
	if (args.voice !== undefined) {
		patch.voice = args.voice ?? undefined;
	}
	if (args.talkVoice !== undefined) {
		patch.talkVoice = args.talkVoice ?? undefined;
	}
	if (args.talkPace !== undefined) {
		patch.talkPace = args.talkPace;
	}
	if (args.talkDirectness !== undefined) {
		patch.talkDirectness = args.talkDirectness ?? undefined;
	}
	if (args.talkLook !== undefined) {
		patch.talkLook = args.talkLook;
	}
	if (args.talkView !== undefined) {
		patch.talkView = args.talkView;
	}

	if (Object.keys(patch).length > 0) {
		await ctx.db.patch("preferences", preferences._id, patch);
	}

	if (memoryTurnedOff) {
		await purgeMemoryOff(ctx, profile._id);
	}
	if (memoryTurnedOff || memoryTurnedOn) {
		await embedReworded(ctx, profile._id);
	}

	if (args.notifications !== undefined) {
		const {
			channelOrder: _ignored,
			chatPreviews: _echoedPreviews,
			dailyQuote: _echoed,
			...notifications
		} = args.notifications;
		await updateNotificationPrefs(
			ctx,
			preferences.emotionalProfileId,
			notifications
		);
	}

	if (args.notificationDailyQuote !== undefined) {
		await updateNotificationPrefs(ctx, preferences.emotionalProfileId, {
			dailyQuote: {
				enabled: args.notificationDailyQuote.enabled,
				slot: args.notificationDailyQuote.slot,
			},
		});
	}

	if (
		args.notificationChatPreviews !== undefined ||
		args.notificationReach !== undefined ||
		args.notificationQuietWindow !== undefined ||
		args.notificationTimezone !== undefined
	) {
		await updateNotificationPrefs(ctx, preferences.emotionalProfileId, {
			...(args.notificationChatPreviews !== undefined && {
				chatPreviews: args.notificationChatPreviews,
			}),
			...(args.notificationReach !== undefined && {
				reach: args.notificationReach,
			}),
			...(args.notificationQuietWindow !== undefined && {
				quietWindow: args.notificationQuietWindow ?? undefined,
			}),
			...(args.notificationTimezone !== undefined && {
				timezone: args.notificationTimezone,
			}),
		});
	}

	return null;
}

/**
 * Partial update of preferences. All fields optional.
 */
export const update = mutation({
	args: updateArgs,
	handler: updatePreferences,
	returns: v.null(),
});

export const getResolvedVoiceSlug = internalQuery({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args): Promise<string | null> => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			return null;
		}
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.unique();
		if (!prefs?.voice) {
			return null;
		}
		return (await hasPremium(ctx, profile)) ? prefs.voice : null;
	},
});
