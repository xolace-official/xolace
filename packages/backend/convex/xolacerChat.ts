import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	action,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { awardAchievement } from "./achievements/award";
import { requireAdult, seekerWhenUnknown } from "./age/gate";
import {
	createXolacerChannel,
	deleteStreamUser,
	freezeStreamChannel,
	getStreamApiKey,
	mintUserToken,
	upsertStreamUsers,
} from "./integrations/stream";
import { requireAuth } from "./lib/auth";
import {
	camperName,
	camperTagOf,
	GENERIC_CAMPER_NAME,
	generateCamperTag,
	legacyCamperTag,
} from "./lib/camperTag";
import {
	type ChatNotificationType,
	chatNotificationsAllowed,
	conversationIdFromChannelId,
	messageNotificationRecipient,
	messageNotificationSuppressed,
	messageNotifiedField,
	xolacerChannelId,
} from "./lib/chatNotifications";
import { purgeModerationEvents } from "./lib/conversationErasure";
import {
	bothPartiesDeleted,
	canDelete,
	canManualRest,
	canRate,
	declineCooldownUntil,
	hasRequestExpired,
	isArchivedFor,
	isAtOpenCap,
	isBlocked,
	isPairBlocked,
	planBlock,
	presenceDisclosed,
} from "./lib/conversationGating";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { specialtyValidator } from "./lib/specialties";
import {
	XOLACE_BROADCAST_CHANNEL_TYPE,
	XOLACE_CHANNEL_ID,
} from "./lib/streamSetup";
import { conversationRoleValidator } from "./lib/validators";
import {
	type ConversationOrigin,
	conversationOrigin,
	meetsRatingFloor,
	rankSuggestionCandidates,
	SUGGESTION_ORIGIN_WINDOW_MS,
} from "./lib/xolacerSuggestion";
import { posthog } from "./posthog";
import { presentProfileIds } from "./presence";
import {
	generatePhotoUploadUrlCore,
	myProfileCore,
	myProfileValidator,
	publishProfileCore,
	setActiveArgs,
	setActiveCore,
	setPhotoArgs,
	setPhotoCore,
	upsertMyProfileArgs,
	upsertMyProfileCore,
} from "./xolacers/myProfile";
import {
	chatEnabled,
	closedReasonValidator,
	countOpen,
	findRating,
	getXolacerProfileByProfileId,
	loadPairBlocked,
	loadPairRows,
	MAX_OPEN_CONVERSATIONS,
	publicRating,
	statusValidator,
	xolacerAvailable,
} from "./xolacers/read";
import {
	directoryCore,
	directoryValidator,
	profileArgs,
	profileCore,
	profileValidator,
} from "./xolacers/roster";

const STATUSES = ["requested", "open", "resting", "closed"] as const;

const originValidator = v.optional(
	v.union(v.literal("suggestion"), v.literal("direct"))
);
/**
 * Why a `resting` row is resting. Absent on rows that rested before the field
 * existed, which read the same as `"quiet"`.
 */
const restingReasonValidator = v.optional(
	v.union(v.literal("manual"), v.literal("quiet"))
);
const pairConversationRowValidator = v.object({
	/** Hidden from this viewer's default list right now. */
	archived: v.boolean(),
	closedReason: closedReasonValidator,
	counterpartName: v.string(),
	counterpartPhotoUrl: v.optional(v.string()),
	/**
	 * The other party is in the app right now. False on any row
	 * `presenceDisclosed` closes.
	 */
	counterpartPresent: v.boolean(),
	counterpartProfileId: v.id("emotional_profiles"),
	id: v.id("xolacer_conversations"),
	kind: v.literal("pair"),
	lastMessageAt: v.optional(v.number()),
	origin: originValidator,
	requestedAt: v.number(),
	restingReason: restingReasonValidator,
	role: v.union(v.literal("user"), v.literal("xolacer")),
	status: statusValidator,
	streamChannelId: v.optional(v.string()),
	xolacerProfileId: v.id("emotional_profiles"),
});

const broadcastConversationRowValidator = v.object({
	channelType: v.string(),
	id: v.string(),
	kind: v.literal("broadcast"),
	lastMessageAt: v.optional(v.number()),
	lastMessageText: v.optional(v.string()),
	streamChannelId: v.string(),
});

const conversationRowValidator = v.union(
	pairConversationRowValidator,
	broadcastConversationRowValidator
);

export const MAX_SEEKER_OPEN_CONVERSATIONS = 3;
export const MAX_PENDING_REQUESTS = 2;
const RESTING_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

const MAX_SUGGESTION_CANDIDATES = 200;

const MAX_TAG_SCAN = 200;

async function takenCamperTags(
	ctx: QueryCtx,
	xolacerProfileId: Id<"emotional_profiles">,
	except?: Id<"xolacer_conversations">
) {
	const tags: string[] = [];
	for (const status of STATUSES) {
		const rows = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_xolacer_and_status", (q) =>
				q.eq("xolacerProfileId", xolacerProfileId).eq("status", status)
			)
			.take(MAX_TAG_SCAN);
		for (const row of rows) {
			if (row._id !== except) {
				tags.push(camperTagOf(row));
			}
		}
	}
	return tags;
}

function camperNameOf(conversation: Doc<"xolacer_conversations">) {
	return camperName(camperTagOf(conversation));
}

async function ensureCamperName(
	ctx: MutationCtx,
	conversation: Doc<"xolacer_conversations">
) {
	if (conversation.camperTag) {
		return camperName(conversation.camperTag);
	}
	const tag = generateCamperTag(
		await takenCamperTags(ctx, conversation.xolacerProfileId, conversation._id),
		legacyCamperTag(conversation._id)
	);
	await ctx.db.patch("xolacer_conversations", conversation._id, {
		camperTag: tag,
	});
	return camperName(tag);
}

async function catalogAvatar(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
) {
	const prefs = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	const avatar = await ctx.db
		.query("avatars")
		.withIndex("by_key", (q) => q.eq("key", prefs?.avatarId ?? "default"))
		.unique();
	return avatar?.url;
}

async function countOpenAsSeeker(
	ctx: QueryCtx,
	userProfileId: Id<"emotional_profiles">
) {
	const open = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) =>
			q.eq("userProfileId", userProfileId).eq("status", "open")
		)
		.take(MAX_SEEKER_OPEN_CONVERSATIONS);
	return open.length;
}

async function requireOpenSlot(
	ctx: QueryCtx,
	party: "seeker" | "xolacer",
	profileId: Id<"emotional_profiles">
) {
	const [openCount, cap] =
		party === "seeker"
			? [await countOpenAsSeeker(ctx, profileId), MAX_SEEKER_OPEN_CONVERSATIONS]
			: [await countOpen(ctx, profileId), MAX_OPEN_CONVERSATIONS];
	if (isAtOpenCap(openCount, cap)) {
		throw new ConvexError({ code: "open_conversation_limit", max: cap, party });
	}
}

async function countPendingRequests(
	ctx: QueryCtx,
	userProfileId: Id<"emotional_profiles">
) {
	const pending = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) =>
			q.eq("userProfileId", userProfileId).eq("status", "requested")
		)
		.take(MAX_PENDING_REQUESTS);
	return pending.length;
}

async function requirePendingRequestSlot(
	ctx: QueryCtx,
	userProfileId: Id<"emotional_profiles">
) {
	if (
		(await countPendingRequests(ctx, userProfileId)) >= MAX_PENDING_REQUESTS
	) {
		throw new ConvexError({
			code: "pending_request_limit",
			max: MAX_PENDING_REQUESTS,
		});
	}
}

function roleIn(
	conversation: Doc<"xolacer_conversations">,
	profileId: string
): "user" | "xolacer" | null {
	if (conversation.userProfileId === profileId) {
		return "user";
	}
	if (conversation.xolacerProfileId === profileId) {
		return "xolacer";
	}
	return null;
}

async function requireConversationParticipant(
	ctx: QueryCtx,
	conversationId: Id<"xolacer_conversations">
) {
	const { user, profile } = await requireAuth(ctx);
	const conversation = await ctx.db.get(
		"xolacer_conversations",
		conversationId
	);
	if (!conversation) {
		throw new Error("Conversation not found");
	}
	const role = roleIn(conversation, profile._id);
	if (!role) {
		throw new Error("Conversation does not belong to this user");
	}
	return { conversation, profile, role, user };
}

/** Feature + role status for the Connect tab. Null-safe when disabled. */
export const status = query({
	args: {},
	handler: async (ctx) => {
		if (!chatEnabled()) {
			return { enabled: false as const };
		}
		const { user, profile } = await requireAuth(ctx);
		const xolacerProfile = user.isXolacer
			? await getXolacerProfileByProfileId(ctx, profile._id)
			: null;
		return {
			enabled: true as const,
			isXolacer: Boolean(user.isXolacer),
			myProfileId: profile._id,
			xolacerActive: Boolean(xolacerProfile?.active),
			xolacerProfileComplete: Boolean(xolacerProfile?.complete),
		};
	},
	returns: v.union(
		v.object({ enabled: v.literal(false) }),
		v.object({
			enabled: v.literal(true),
			isXolacer: v.boolean(),
			myProfileId: v.id("emotional_profiles"),
			xolacerActive: v.boolean(),
			xolacerProfileComplete: v.boolean(),
		})
	),
});

export const suggestionValidator = v.object({
	displayName: v.string(),
	photoUrl: v.optional(v.string()),
	/** In the app when the match was made. */
	present: v.optional(v.boolean()),
	rating: v.optional(v.number()),
	ratingCount: v.number(),
	specialties: v.array(specialtyValidator),
	specialty: specialtyValidator,
	xolacerProfileId: v.id("emotional_profiles"),
});

/**
 * Active, complete Xolacers who declare the specialty, meet the rating floor
 * and can take a chat now, leaving out the caller, anyone they already asked
 * and blocked pairs. Unranked.
 */
async function specialtyCandidates(
	ctx: QueryCtx,
	callerId: Id<"emotional_profiles">,
	specialty: Infer<typeof specialtyValidator>
) {
	// `specialties` is an array field, so it can't be indexed — the specialty
	// filter has to run in memory, which means the scan feeding it must not be
	// truncated first.
	const declaring: Doc<"xolacer_profiles">[] = [];
	for await (const xolacer of ctx.db
		.query("xolacer_profiles")
		.withIndex("by_complete_and_active", (q) =>
			q.eq("complete", true).eq("active", true)
		)) {
		if (xolacer.emotionalProfileId === callerId) {
			continue;
		}
		if (!xolacer.specialties?.includes(specialty)) {
			continue;
		}
		if (!meetsRatingFloor(xolacer)) {
			continue;
		}
		declaring.push(xolacer);
		if (declaring.length >= MAX_SUGGESTION_CANDIDATES) {
			break;
		}
	}

	const present = await presentProfileIds(ctx);

	const candidates: {
		openCount: number;
		present: boolean;
		xolacer: Doc<"xolacer_profiles">;
		xolacerProfileId: Id<"emotional_profiles">;
	}[] = [];
	for (const xolacer of declaring) {
		const { forward, reverse } = await loadPairRows(
			ctx,
			callerId,
			xolacer.emotionalProfileId
		);
		if (forward) {
			continue;
		}

		if (isPairBlocked(forward, reverse)) {
			continue;
		}
		const openCount = await countOpen(ctx, xolacer.emotionalProfileId);
		if (!xolacerAvailable(xolacer, openCount)) {
			continue;
		}
		candidates.push({
			openCount,
			present: present.has(xolacer.emotionalProfileId),
			xolacer,
			xolacerProfileId: xolacer.emotionalProfileId,
		});
	}

	return candidates;
}

async function eligibleSuggestions(ctx: QueryCtx, sessionId: Id<"sessions">) {
	if (!chatEnabled()) {
		return null;
	}

	const { profile } = await requireAuth(ctx);
	const session = await ctx.db.get("sessions", sessionId);
	if (!session || session.emotionalProfileId !== profile._id) {
		return null;
	}

	const metadata = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.unique();
	const specialty = metadata?.suggestedSpecialty;
	if (!specialty) {
		return null;
	}

	const turns = await ctx.db
		.query("session_turns")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.take(4);
	if (turns.some((turn) => turn.userInput)) {
		return null;
	}

	const candidates = await specialtyCandidates(ctx, profile._id, specialty);

	return {
		candidates: rankSuggestionCandidates(candidates, sessionId).map((c) => ({
			displayName: c.xolacer.displayName ?? "Xolacer",
			photoUrl: c.xolacer.photoUrl,
			present: c.present,
			specialties: c.xolacer.specialties ?? [],
			specialty,
			xolacerProfileId: c.xolacerProfileId,
			...publicRating(c.xolacer),
		})),
		emotionalProfileId: profile._id,
		rawInput: session.rawInput,
	};
}

/**
 * The one xolacer this session would offer, or null.
 *
 * @deprecated Ranks without meaning; current clients call the read-time action
 * `ai/xolacers/suggest:sessionSuggestion` (#570).
 */
// DEPRECATED(remove-after: app >= 1.16.0): pre-#570 clients read this; the action replaces it.
export const sessionSuggestion = query({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) =>
		(await eligibleSuggestions(ctx, args.sessionId))?.candidates[0] ?? null,
	returns: v.union(v.null(), suggestionValidator),
});

/**
 * The one Xolacer a support kit's "Xolacer by specialty" item would open, or
 * null (#1234): kindling's specialty match, with no session. A kit item
 * names a specialty only, never a person; the person is picked here, when
 * the item is opened, ranked as a session's would be.
 */
export const specialtySuggestion = query({
	args: { specialty: specialtyValidator },
	handler: async (ctx, { specialty }) => {
		if (!chatEnabled()) {
			return null;
		}
		const { profile } = await requireAuth(ctx);
		const [first] = rankSuggestionCandidates(
			await specialtyCandidates(ctx, profile._id, specialty),
			profile._id
		);
		return first
			? {
					displayName: first.xolacer.displayName ?? "Xolacer",
					photoUrl: first.xolacer.photoUrl,
					present: first.present,
					specialties: first.xolacer.specialties ?? [],
					specialty,
					xolacerProfileId: first.xolacerProfileId,
					...publicRating(first.xolacer),
				}
			: null;
	},
	returns: v.union(v.null(), suggestionValidator),
});

export const suggestionCandidates = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => await eligibleSuggestions(ctx, args.sessionId),
	returns: v.union(
		v.null(),
		v.object({
			candidates: v.array(suggestionValidator),
			emotionalProfileId: v.id("emotional_profiles"),
			rawInput: v.optional(v.string()),
		})
	),
});

export const myConversations = query({
	args: {},
	handler: async (ctx) => {
		const { user, profile } = await requireAuth(ctx);

		const pairsEnabled = chatEnabled();
		const asUser = pairsEnabled
			? await ctx.db
					.query("xolacer_conversations")
					.withIndex("by_user_and_status", (q) =>
						q.eq("userProfileId", profile._id)
					)
					.take(100)
			: [];

		const asXolacer =
			pairsEnabled && user.isXolacer
				? await ctx.db
						.query("xolacer_conversations")
						.withIndex("by_xolacer_and_status", (q) =>
							q.eq("xolacerProfileId", profile._id)
						)
						.take(100)
				: [];

		const anyDisclosed = [...asUser, ...asXolacer].some((conversation) =>
			presenceDisclosed(conversation.status)
		);
		const present = anyDisclosed ? await presentProfileIds(ctx) : null;
		const counterpartPresent = (
			conversation: Doc<"xolacer_conversations">,
			counterpartProfileId: Id<"emotional_profiles">
		) =>
			presenceDisclosed(conversation.status) &&
			(present?.has(counterpartProfileId) ?? false);

		// biome-ignore lint/suspicious/noEvolvingTypes: the pushed rows' union is the type clients get back; the validator's union is narrower and breaks mobile's thread hook.
		const rows = [];
		for (const conversation of asUser) {
			if (isBlocked(conversation.closedReason)) {
				continue;
			}
			if (conversation.deletedByUser) {
				continue;
			}
			const xolacer = await getXolacerProfileByProfileId(
				ctx,
				conversation.xolacerProfileId
			);
			rows.push({
				archived: isArchivedFor(conversation, "user"),
				closedReason: conversation.closedReason,
				counterpartName: xolacer?.displayName ?? "Xolacer",
				counterpartPhotoUrl: xolacer?.photoUrl,
				counterpartPresent: counterpartPresent(
					conversation,
					conversation.xolacerProfileId
				),
				counterpartProfileId: conversation.xolacerProfileId,
				id: conversation._id,
				kind: "pair" as const,
				lastMessageAt: conversation.lastMessageAt,
				requestedAt: conversation.requestedAt,
				restingReason: conversation.restingReason,
				role: "user" as const,
				status: conversation.status,
				streamChannelId: conversation.streamChannelId,
				xolacerProfileId: conversation.xolacerProfileId,
			});
		}
		for (const conversation of asXolacer) {
			if (isBlocked(conversation.closedReason)) {
				continue;
			}
			if (conversation.deletedByXolacer) {
				continue;
			}
			rows.push({
				archived: isArchivedFor(conversation, "xolacer"),
				closedReason: conversation.closedReason,
				counterpartName: camperNameOf(conversation),
				counterpartPhotoUrl: await catalogAvatar(
					ctx,
					conversation.userProfileId
				),
				counterpartPresent: counterpartPresent(
					conversation,
					conversation.userProfileId
				),
				counterpartProfileId: conversation.userProfileId,
				id: conversation._id,
				kind: "pair" as const,
				lastMessageAt: conversation.lastMessageAt,
				origin: conversation.origin,
				requestedAt: conversation.requestedAt,
				restingReason: conversation.restingReason,
				role: "xolacer" as const,
				status: conversation.status,
				streamChannelId: conversation.streamChannelId,
				xolacerProfileId: conversation.xolacerProfileId,
			});
		}

		const xolaceCache = await ctx.db.query("xolace_channel_cache").first();
		rows.push({
			channelType: XOLACE_BROADCAST_CHANNEL_TYPE,
			id: XOLACE_CHANNEL_ID,
			kind: "broadcast" as const,
			lastMessageAt: xolaceCache?.sentAt,
			lastMessageText: xolaceCache?.text,
			streamChannelId: XOLACE_CHANNEL_ID,
		});

		rows.sort((a, b) => {
			const aKey = a.lastMessageAt ?? (a.kind === "pair" ? a.requestedAt : 0);
			const bKey = b.lastMessageAt ?? (b.kind === "pair" ? b.requestedAt : 0);
			return bKey - aKey;
		});
		return rows;
	},
	returns: v.array(conversationRowValidator),
});

export const getConversation = query({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			return null;
		}
		const { profile, conversation, role } =
			await requireConversationParticipant(ctx, args.conversationId);

		const xolacer = await getXolacerProfileByProfileId(
			ctx,
			conversation.xolacerProfileId
		);
		const openCount = await countOpen(ctx, conversation.xolacerProfileId);
		const resumable = xolacerAvailable(xolacer, openCount);

		const existingRating =
			role === "user" ? await findRating(ctx, conversation._id) : null;

		const counterpartProfileId =
			role === "user"
				? conversation.xolacerProfileId
				: conversation.userProfileId;
		const counterpartPresent =
			conversation.status === "requested" &&
			(await presentProfileIds(ctx)).has(counterpartProfileId);

		return {
			canRate: canRate(conversation, role),
			closedReason: conversation.closedReason,
			counterpartName:
				role === "user"
					? (xolacer?.displayName ?? "Xolacer")
					: camperNameOf(conversation),
			counterpartPhotoUrl:
				role === "user"
					? xolacer?.photoUrl
					: await catalogAvatar(ctx, conversation.userProfileId),
			counterpartPresent,
			counterpartProfileId,
			id: conversation._id,
			lastMessageAt: conversation.lastMessageAt,
			myRating: existingRating?.rating,
			myStreamUserId: profile._id,
			origin: conversation.origin,
			requestedAt: conversation.requestedAt,
			restingReason: conversation.restingReason,
			resumable,
			role,
			status: conversation.status,
			streamChannelId: conversation.streamChannelId,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			canRate: v.boolean(),
			closedReason: closedReasonValidator,
			counterpartName: v.string(),
			counterpartPhotoUrl: v.optional(v.string()),
			counterpartPresent: v.boolean(),
			counterpartProfileId: v.id("emotional_profiles"),
			id: v.id("xolacer_conversations"),
			lastMessageAt: v.optional(v.number()),
			myRating: v.optional(v.number()),
			myStreamUserId: v.id("emotional_profiles"),
			origin: originValidator,
			requestedAt: v.number(),
			restingReason: restingReasonValidator,
			resumable: v.boolean(),
			role: v.union(v.literal("user"), v.literal("xolacer")),
			status: statusValidator,
			streamChannelId: v.optional(v.string()),
		})
	),
});

async function captureRequestSent(
	ctx: MutationCtx,
	distinctId: Id<"emotional_profiles">,
	origin: ConversationOrigin
) {
	try {
		await posthog.capture(ctx, {
			distinctId,
			event: "xolacer_request_sent",
			properties: { origin },
		});
	} catch (error) {
		console.error("xolacer_request_sent capture failed", error);
	}
}

async function notifyConversation(
	ctx: MutationCtx,
	type: ChatNotificationType,
	conversationId: Id<"xolacer_conversations">,
	recipientProfileId: Id<"emotional_profiles">,
	counterpartName?: string
) {
	await ctx.scheduler.runAfter(0, internal.chatNotifications.send, {
		conversationId,
		counterpartName,
		emotionalProfileId: recipientProfileId,
		type,
	});
}

async function deriveOrigin(
	ctx: QueryCtx,
	userProfileId: Id<"emotional_profiles">,
	xolacer: Doc<"xolacer_profiles">
) {
	const since = Date.now() - SUGGESTION_ORIGIN_WINDOW_MS;
	for await (const row of ctx.db
		.query("emotional_metadata")
		.withIndex("by_profile_createdAt", (q) =>
			q.eq("emotionalProfileId", userProfileId).gte("createdAt", since)
		)) {
		const suggested = row.suggestedSpecialty;
		if (!suggested) {
			continue;
		}
		if (conversationOrigin([suggested], xolacer.specialties) === "suggestion") {
			return "suggestion";
		}
	}
	return "direct";
}

export const requestConversation = mutation({
	args: {
		/**
		 * The app version asking. Absent from binaries that predate the age
		 * gate.
		 */
		clientVersion: v.optional(v.string()),
		xolacerProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { profile, user } = await requireAuth(ctx);
		if (profile._id === args.xolacerProfileId) {
			throw new Error("Cannot request a conversation with yourself");
		}

		const { forward: existing, reverse } = await loadPairRows(
			ctx,
			profile._id,
			args.xolacerProfileId
		);

		const live =
			existing?.status === "requested" || existing?.status === "open";
		if (!live) {
			await requireAdult(
				ctx,
				{ profile, user },
				seekerWhenUnknown(args.clientVersion),
				Date.now()
			);
		}

		const xolacer = await getXolacerProfileByProfileId(
			ctx,
			args.xolacerProfileId
		);
		const openCount = await countOpen(ctx, args.xolacerProfileId);
		if (!xolacerAvailable(xolacer, openCount)) {
			throw new Error("This xolacer is not taking conversations right now");
		}

		if (
			existing &&
			(existing.status === "requested" || existing.status === "open")
		) {
			return existing._id;
		}

		if (isPairBlocked(existing, reverse)) {
			throw new Error("This conversation can no longer be reopened");
		}

		if (existing) {
			if (existing.status === "resting") {
				await requireOpenSlot(ctx, "seeker", profile._id);
				await ctx.db.patch("xolacer_conversations", existing._id, {
					restingReason: undefined,
					status: "open",
				});
				return existing._id;
			}
			if (existing.closedReason === "xolacer_left") {
				throw new Error("This conversation can no longer be reopened");
			}
			const retryAt = declineCooldownUntil(existing, Date.now());
			if (retryAt !== undefined) {
				throw new ConvexError({ code: "decline_cooldown", until: retryAt });
			}
			await requireOpenSlot(ctx, "seeker", profile._id);
			await requirePendingRequestSlot(ctx, profile._id);
			const origin = await deriveOrigin(ctx, profile._id, xolacer);
			await ctx.db.patch("xolacer_conversations", existing._id, {
				closedReason: undefined,
				deletedByUser: undefined,
				deletedByXolacer: undefined,
				origin,
				requestedAt: Date.now(),
				status: "requested",
			});
			await captureRequestSent(ctx, profile._id, origin);
			await notifyConversation(
				ctx,
				"chat_request",
				existing._id,
				args.xolacerProfileId,
				await ensureCamperName(ctx, existing)
			);
			return existing._id;
		}

		await requireOpenSlot(ctx, "seeker", profile._id);
		await requirePendingRequestSlot(ctx, profile._id);
		const origin = await deriveOrigin(ctx, profile._id, xolacer);
		const camperTag = generateCamperTag(
			await takenCamperTags(ctx, args.xolacerProfileId)
		);
		const conversationId = await ctx.db.insert("xolacer_conversations", {
			camperTag,
			origin,
			requestedAt: Date.now(),
			status: "requested",
			userProfileId: profile._id,
			xolacerProfileId: args.xolacerProfileId,
		});
		await awardAchievement(ctx, profile._id, "asked-for-chat");
		await captureRequestSent(ctx, profile._id, origin);
		await notifyConversation(
			ctx,
			"chat_request",
			conversationId,
			args.xolacerProfileId,
			camperName(camperTag)
		);
		return conversationId;
	},
	returns: v.id("xolacer_conversations"),
});

export const getForAccept = internalQuery({
	args: {
		conversationId: v.id("xolacer_conversations"),
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { conversation, profile, role, user } =
			await requireConversationParticipant(ctx, args.conversationId);
		if (role !== "xolacer") {
			throw new Error("Only the xolacer can accept");
		}
		await requireAdult(ctx, { profile, user }, "allow", clientNow(args.now));
		if (conversation.status !== "requested") {
			throw new Error("Request is no longer pending");
		}
		await requireOpenSlot(ctx, "xolacer", conversation.xolacerProfileId);
		await requireOpenSlot(ctx, "seeker", conversation.userProfileId);
		return {
			userImage: await catalogAvatar(ctx, conversation.userProfileId),
			userProfileId: conversation.userProfileId,
			xolacerImage: await catalogAvatar(ctx, conversation.xolacerProfileId),
			xolacerProfileId: conversation.xolacerProfileId,
		};
	},
	returns: v.object({
		userImage: v.optional(v.string()),
		userProfileId: v.id("emotional_profiles"),
		xolacerImage: v.optional(v.string()),
		xolacerProfileId: v.id("emotional_profiles"),
	}),
});

async function captureRequestAccepted(
	ctx: MutationCtx,
	conversation: Doc<"xolacer_conversations">
) {
	try {
		const recipientPresent = (await presentProfileIds(ctx)).has(
			conversation.xolacerProfileId
		);
		await posthog.capture(ctx, {
			distinctId: conversation.xolacerProfileId,
			event: "xolacer_request_accepted",
			properties: {
				latencyMs: Date.now() - conversation.requestedAt,
				recipientPresent,
			},
		});
	} catch (error) {
		console.error("xolacer_request_accepted capture failed", error);
	}
}

export const markAccepted = internalMutation({
	args: {
		conversationId: v.id("xolacer_conversations"),
		streamChannelId: v.string(),
	},
	handler: async (ctx, args) => {
		const conversation = await ctx.db.get(
			"xolacer_conversations",
			args.conversationId
		);
		if (conversation?.status !== "requested") {
			return;
		}
		await requireOpenSlot(ctx, "xolacer", conversation.xolacerProfileId);
		await requireOpenSlot(ctx, "seeker", conversation.userProfileId);
		await ctx.db.patch("xolacer_conversations", args.conversationId, {
			acceptedAt: Date.now(),
			lastMessageAt: Date.now(),
			status: "open",
			streamChannelId: args.streamChannelId,
		});
		await captureRequestAccepted(ctx, conversation);
		const xolacer = await getXolacerProfileByProfileId(
			ctx,
			conversation.xolacerProfileId
		);
		await notifyConversation(
			ctx,
			"chat_accepted",
			args.conversationId,
			conversation.userProfileId,
			xolacer?.displayName ?? "Xolacer"
		);
	},
	returns: v.null(),
});

/**
 * Accept a request: create the Stream channel, then flip the row to open.
 * Channel id is deterministic per conversation, so a retry after a partial
 * failure is idempotent.
 */
export const acceptRequest = action({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const info: {
			userProfileId: Id<"emotional_profiles">;
			xolacerProfileId: Id<"emotional_profiles">;
			xolacerImage?: string;
			userImage?: string;
		} = await ctx.runQuery(internal.xolacerChat.getForAccept, {
			conversationId: args.conversationId,
			now: Date.now(),
		});

		const channelId = xolacerChannelId(args.conversationId);
		await upsertStreamUsers([
			{
				id: info.xolacerProfileId,
				image: info.xolacerImage,
				name: GENERIC_CAMPER_NAME,
			},
			{
				id: info.userProfileId,
				image: info.userImage,
				name: GENERIC_CAMPER_NAME,
			},
		]);
		await createXolacerChannel(
			channelId,
			[info.xolacerProfileId, info.userProfileId],
			info.xolacerProfileId
		);

		await ctx.runMutation(internal.xolacerChat.markAccepted, {
			conversationId: args.conversationId,
			streamChannelId: channelId,
		});
		return null;
	},
	returns: v.null(),
});

export const declineRequest = mutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { conversation, role } = await requireConversationParticipant(
			ctx,
			args.conversationId
		);
		if (role !== "xolacer") {
			throw new Error("Only the xolacer can decline");
		}
		if (conversation.status !== "requested") {
			return null;
		}
		await ctx.db.patch("xolacer_conversations", args.conversationId, {
			closedReason: "declined",
			declinedAt: Date.now(),
			status: "closed",
		});
		await notifyConversation(
			ctx,
			"chat_declined",
			args.conversationId,
			conversation.userProfileId
		);
		return null;
	},
	returns: v.null(),
});

/**
 * Wrap an open conversation up early — the same `resting` transition the quiet
 * sweep reaches on its own, taken deliberately. Nothing new is locked down: the
 * seeker can still read and send exactly as on a swept row, and either side can
 * pick it back up through `resumeConversation`.
 */
export const restConversation = mutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { conversation, role } = await requireConversationParticipant(
			ctx,
			args.conversationId
		);
		if (!canManualRest(conversation, role)) {
			throw new Error("This conversation can't be closed");
		}
		await ctx.db.patch("xolacer_conversations", args.conversationId, {
			restingReason: "manual",
			status: "resting",
		});
		return null;
	},
	returns: v.null(),
});

/** Hide this row from my own list. Either role, any status. */
export const archiveConversation = mutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { role } = await requireConversationParticipant(
			ctx,
			args.conversationId
		);
		const now = Date.now();
		await ctx.db.patch(
			"xolacer_conversations",
			args.conversationId,
			role === "user" ? { archivedByUserAt: now } : { archivedByXolacerAt: now }
		);
		return null;
	},
	returns: v.null(),
});

/** The undo, from the Archived view. Clears only this viewer's stamp. */
export const unarchiveConversation = mutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { role } = await requireConversationParticipant(
			ctx,
			args.conversationId
		);
		await ctx.db.patch(
			"xolacer_conversations",
			args.conversationId,
			role === "user"
				? { archivedByUserAt: undefined }
				: { archivedByXolacerAt: undefined }
		);
		return null;
	},
	returns: v.null(),
});

/**
 * Remove this row from my own list for good — only ever on a request that was
 * declined or expired (`canDelete`). Per-side, like archive: setting my flag
 * never touches what the other party sees.
 */
export const deleteConversation = mutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { conversation, role } = await requireConversationParticipant(
			ctx,
			args.conversationId
		);
		if (!canDelete(conversation)) {
			throw new Error("This conversation can't be deleted");
		}
		const mine =
			role === "user" ? { deletedByUser: true } : { deletedByXolacer: true };
		if (bothPartiesDeleted({ ...conversation, ...mine })) {
			await purgeModerationEvents(ctx, args.conversationId);
			await ctx.db.delete("xolacer_conversations", args.conversationId);
			return null;
		}
		await ctx.db.patch("xolacer_conversations", args.conversationId, mine);
		return null;
	},
	returns: v.null(),
});

export const getForBlock = internalQuery({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		const { conversation } = await requireConversationParticipant(
			ctx,
			args.conversationId
		);
		return planBlock(
			await loadPairRows(
				ctx,
				conversation.userProfileId,
				conversation.xolacerProfileId
			)
		);
	},
	returns: v.object({
		channelsToFreeze: v.array(v.string()),
		noop: v.boolean(),
		rowsToClose: v.array(v.id("xolacer_conversations")),
	}),
});

export const markBlocked = internalMutation({
	args: { conversationIds: v.array(v.id("xolacer_conversations")) },
	handler: async (ctx, args) => {
		for (const conversationId of args.conversationIds) {
			const conversation = await ctx.db.get(
				"xolacer_conversations",
				conversationId
			);
			if (!conversation || isBlocked(conversation.closedReason)) {
				continue;
			}
			await ctx.db.patch("xolacer_conversations", conversationId, {
				closedReason: "blocked",
				status: "closed",
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Block the other party: freeze every Stream channel the pair holds, then close
 * every row they hold. If a freeze throws, nothing is marked and the user
 * retries. There is no unblock.
 */
export const blockConversation = action({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const plan: {
			noop: boolean;
			channelsToFreeze: string[];
			rowsToClose: Id<"xolacer_conversations">[];
		} = await ctx.runQuery(internal.xolacerChat.getForBlock, {
			conversationId: args.conversationId,
		});
		if (plan.noop) {
			return null;
		}
		for (const channelId of plan.channelsToFreeze) {
			await freezeStreamChannel(channelId);
		}
		await ctx.runMutation(internal.xolacerChat.markBlocked, {
			conversationIds: plan.rowsToClose,
		});
		return null;
	},
	returns: v.null(),
});

export const resumeConversation = mutation({
	args: {
		/**
		 * The app version asking. Absent from binaries that predate the age
		 * gate.
		 */
		clientVersion: v.optional(v.string()),
		conversationId: v.id("xolacer_conversations"),
	},
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { conversation, profile, role, user } =
			await requireConversationParticipant(ctx, args.conversationId);
		if (conversation.status !== "resting") {
			return { resumed: conversation.status === "open" };
		}
		if (role === "user") {
			await requireAdult(
				ctx,
				{ profile, user },
				seekerWhenUnknown(args.clientVersion),
				Date.now()
			);
		}

		const xolacer = await getXolacerProfileByProfileId(
			ctx,
			conversation.xolacerProfileId
		);
		const openCount = await countOpen(ctx, conversation.xolacerProfileId);
		if (!xolacerAvailable(xolacer, openCount)) {
			return { resumed: false };
		}
		if (
			await loadPairBlocked(
				ctx,
				conversation.userProfileId,
				conversation.xolacerProfileId
			)
		) {
			return { resumed: false };
		}
		await requireOpenSlot(ctx, "seeker", conversation.userProfileId);
		await ctx.db.patch("xolacer_conversations", args.conversationId, {
			lastMessageAt: Date.now(),
			restingReason: undefined,
			status: "open",
		});
		return { resumed: true };
	},
	returns: v.object({ resumed: v.boolean() }),
});

/** Client calls this after each sent message; drives the resting sweep. */
export const touchConversation = mutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			return null;
		}
		const { conversation } = await requireConversationParticipant(
			ctx,
			args.conversationId
		);
		if (conversation.status !== "open") {
			return null;
		}
		await ctx.db.patch("xolacer_conversations", args.conversationId, {
			lastMessageAt: Date.now(),
		});
		return null;
	},
	returns: v.null(),
});

async function webhookAlreadySeen(
	ctx: MutationCtx,
	webhookId: string | undefined
): Promise<boolean> {
	if (!webhookId) {
		return false;
	}
	const seen = await ctx.db
		.query("stream_webhook_events")
		.withIndex("by_webhookId", (q) => q.eq("webhookId", webhookId))
		.unique();
	if (seen) {
		return true;
	}
	await ctx.db.insert("stream_webhook_events", { webhookId });
	return false;
}

async function cacheXolaceChannelMessage(
	ctx: MutationCtx,
	senderId: string,
	text: string | undefined
): Promise<{ suppressed: boolean }> {
	const now = Date.now();
	const existing = await ctx.db.query("xolace_channel_cache").first();
	const suppressed = messageNotificationSuppressed(
		existing?.lastNotifiedAt,
		now
	);
	const row = {
		lastNotifiedAt: suppressed ? existing?.lastNotifiedAt : now,
		senderId,
		sentAt: now,
		text: text ?? "",
	};
	if (existing) {
		await ctx.db.patch("xolace_channel_cache", existing._id, row);
	} else {
		await ctx.db.insert("xolace_channel_cache", row);
	}
	return { suppressed };
}

export const notifyNewMessage = internalMutation({
	args: {
		channelId: v.string(),
		senderId: v.string(),
		text: v.optional(v.string()),
		// Stream's `X-Webhook-Id`, stable across its retries of the same event.
		webhookId: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		if (args.channelId === XOLACE_CHANNEL_ID) {
			if (!(await webhookAlreadySeen(ctx, args.webhookId))) {
				const { suppressed } = await cacheXolaceChannelMessage(
					ctx,
					args.senderId,
					args.text
				);
				const senderProfileId = ctx.db.normalizeId(
					"emotional_profiles",
					args.senderId
				);
				if (senderProfileId) {
					await ctx.scheduler.runAfter(
						0,
						internal.xolaceChannelNotifications.broadcastXolaceChannelPush,
						{
							excludeProfileId: senderProfileId,
							silent: suppressed,
						}
					);
				}
			}
			return null;
		}

		if (!chatEnabled()) {
			return null;
		}

		const rawId = conversationIdFromChannelId(args.channelId);
		if (!rawId) {
			return null;
		}
		const conversationId = ctx.db.normalizeId("xolacer_conversations", rawId);
		if (!conversationId) {
			return null;
		}

		const conversation = await ctx.db.get(
			"xolacer_conversations",
			conversationId
		);
		if (!conversation) {
			return null;
		}

		const alreadyCounted = await webhookAlreadySeen(ctx, args.webhookId);
		if (!alreadyCounted) {
			await ctx.db.patch("xolacer_conversations", conversationId, {
				lastMessageAt: Math.max(conversation.lastMessageAt ?? 0, Date.now()),
				messageCount: (conversation.messageCount ?? 0) + 1,
			});
		}

		const senderRole = roleIn(conversation, args.senderId);
		const delivery =
			!alreadyCounted && senderRole ? { conversationId, senderRole } : null;

		const seekerSpokeAfterAccept =
			!alreadyCounted &&
			senderRole === "user" &&
			conversation.acceptedAt !== undefined;
		if (seekerSpokeAfterAccept) {
			await awardAchievement(
				ctx,
				conversation.userProfileId,
				"first-xolacer-chat"
			);
		}

		if (conversation.status !== "open") {
			return delivery;
		}

		const recipientProfileId = messageNotificationRecipient(
			conversation,
			args.senderId
		);
		if (!recipientProfileId) {
			return delivery;
		}

		const now = Date.now();
		const notifiedField = messageNotifiedField(
			conversation,
			recipientProfileId
		);
		const suppressed = messageNotificationSuppressed(
			conversation[notifiedField],
			now
		);

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", recipientProfileId)
			)
			.unique();
		if (!chatNotificationsAllowed(preferences?.notifications)) {
			return delivery;
		}

		if (suppressed) {
			await ctx.scheduler.runAfter(
				0,
				internal.chatNotifications.sendMessagePush,
				{
					conversationId,
					counterpartName: "",
					emotionalProfileId: recipientProfileId,
					silent: true,
				}
			);
			return delivery;
		}

		await ctx.db.patch("xolacer_conversations", conversationId, {
			[notifiedField]: now,
		});

		const senderIsXolacer = recipientProfileId === conversation.userProfileId;
		const xolacer = senderIsXolacer
			? await getXolacerProfileByProfileId(ctx, conversation.xolacerProfileId)
			: null;
		await ctx.scheduler.runAfter(
			0,
			internal.chatNotifications.sendMessagePush,
			{
				conversationId,
				counterpartName: senderIsXolacer
					? (xolacer?.displayName ?? "Xolacer")
					: await ensureCamperName(ctx, conversation),
				emotionalProfileId: recipientProfileId,
			}
		);
		return delivery;
	},
	returns: v.union(
		v.null(),
		v.object({
			conversationId: v.id("xolacer_conversations"),
			senderRole: conversationRoleValidator,
		})
	),
});

/**
 * Rate the xolacer, or change a rating already given. Only the person who asked
 * to talk may rate, and only once real messages were exchanged.
 */
export const rateConversation = mutation({
	args: {
		conversationId: v.id("xolacer_conversations"),
		rating: v.number(),
	},
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}

		const rounded = Math.round(args.rating);
		if (rounded < 1 || rounded > 5) {
			throw new Error("Rating must be between 1 and 5");
		}

		const { profile, conversation, role } =
			await requireConversationParticipant(ctx, args.conversationId);
		if (role !== "user") {
			throw new Error("Only the requester can rate");
		}
		if (isBlocked(conversation.closedReason)) {
			throw new Error("This conversation is closed");
		}
		if (!canRate(conversation, role)) {
			throw new Error("Nothing to rate yet");
		}

		const xolacer = await ctx.db
			.query("xolacer_profiles")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", conversation.xolacerProfileId)
			)
			.unique();
		if (!xolacer) {
			throw new Error("Xolacer profile not found");
		}

		const existing = await findRating(ctx, args.conversationId);
		const now = Date.now();

		if (existing) {
			if (existing.rating === rounded) {
				return null;
			}
			await ctx.db.patch("conversation_ratings", existing._id, {
				rating: rounded,
				updatedAt: now,
			});
			await ctx.db.patch("xolacer_profiles", xolacer._id, {
				ratingSum: (xolacer.ratingSum ?? 0) - existing.rating + rounded,
				updatedAt: now,
			});
			return null;
		}

		await ctx.db.insert("conversation_ratings", {
			conversationId: args.conversationId,
			createdAt: now,
			raterProfileId: profile._id,
			rating: rounded,
			updatedAt: now,
			xolacerProfileId: conversation.xolacerProfileId,
		});
		await ctx.db.patch("xolacer_profiles", xolacer._id, {
			ratingCount: (xolacer.ratingCount ?? 0) + 1,
			ratingSum: (xolacer.ratingSum ?? 0) + rounded,
			updatedAt: now,
		});
		return null;
	},
	returns: v.null(),
});

export const getStreamIdentity = internalQuery({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		return {
			image: await catalogAvatar(ctx, profile._id),
			name: GENERIC_CAMPER_NAME,
			userId: profile._id,
		};
	},
	returns: v.object({
		image: v.optional(v.string()),
		name: v.string(),
		userId: v.id("emotional_profiles"),
	}),
});

/** Mint the Stream user token for the authenticated user. */
export const getStreamToken = action({
	args: {},
	handler: async (ctx) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const identity: {
			userId: Id<"emotional_profiles">;
			name: string;
			image?: string;
		} = await ctx.runQuery(internal.xolacerChat.getStreamIdentity, {});
		await upsertStreamUsers([
			{ id: identity.userId, image: identity.image, name: identity.name },
		]);
		const token = await mintUserToken(identity.userId);
		return {
			apiKey: getStreamApiKey(),
			token,
			userId: identity.userId as string,
		};
	},
	returns: v.object({
		apiKey: v.string(),
		token: v.string(),
		userId: v.string(),
	}),
});

/**
 * @deprecated Call `xolacers/roster:directory`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/roster.directory.
export const directory = query({
	args: {},
	handler: directoryCore,
	returns: directoryValidator,
});

/**
 * @deprecated Call `xolacers/roster:profile`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/roster.profile.
export const xolacerProfile = query({
	args: profileArgs,
	handler: profileCore,
	returns: profileValidator,
});

/**
 * @deprecated Call `xolacers/myProfile:myProfile`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/myProfile.myProfile.
export const myXolacerProfile = query({
	args: {},
	handler: myProfileCore,
	returns: myProfileValidator,
});

/**
 * @deprecated Call `xolacers/myProfile:upsertMyProfile`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/myProfile.upsertMyProfile.
export const upsertMyXolacerProfile = mutation({
	args: upsertMyProfileArgs,
	handler: upsertMyProfileCore,
	returns: v.null(),
});

/**
 * @deprecated Call `xolacers/myProfile:generatePhotoUploadUrl`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/myProfile.generatePhotoUploadUrl.
export const generatePhotoUploadUrl = mutation({
	args: {},
	handler: generatePhotoUploadUrlCore,
	returns: v.string(),
});

/**
 * @deprecated Call `xolacers/myProfile:setPhoto`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/myProfile.setPhoto.
export const setXolacerPhoto = mutation({
	args: setPhotoArgs,
	handler: setPhotoCore,
	returns: v.null(),
});

/**
 * @deprecated Call `xolacers/myProfile:publishProfile`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/myProfile.publishProfile.
export const publishProfile = mutation({
	args: {},
	handler: publishProfileCore,
	returns: v.null(),
});

/**
 * @deprecated Call `xolacers/myProfile:setActive`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/myProfile.setActive.
export const setXolacerActive = mutation({
	args: setActiveArgs,
	handler: setActiveCore,
	returns: v.null(),
});

export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();

		const quiet = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_status_and_lastMessageAt", (q) =>
				q.eq("status", "open").lt("lastMessageAt", now - RESTING_AFTER_MS)
			)
			.take(100);
		for (const conversation of quiet) {
			await ctx.db.patch("xolacer_conversations", conversation._id, {
				restingReason: "quiet",
				status: "resting",
			});
		}

		const requested = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_status_and_lastMessageAt", (q) =>
				q.eq("status", "requested")
			)
			.take(100);
		for (const conversation of requested) {
			if (hasRequestExpired(conversation.requestedAt, now)) {
				await ctx.db.patch("xolacer_conversations", conversation._id, {
					closedReason: "expired",
					status: "closed",
				});
				await notifyConversation(
					ctx,
					"chat_expired",
					conversation._id,
					conversation.userProfileId
				);
			}
		}

		const stale = await ctx.db
			.query("stream_webhook_events")
			.withIndex("by_creation_time", (q) =>
				q.lt("_creationTime", now - 24 * 60 * 60 * 1000)
			)
			.take(500);
		for (const row of stale) {
			await ctx.db.delete("stream_webhook_events", row._id);
		}
	},
	returns: v.null(),
});

export const purgeStreamUser = internalAction({
	args: { profileId: v.string() },
	handler: async (_ctx, args) => {
		try {
			await deleteStreamUser(args.profileId);
		} catch (error) {
			console.error(
				`[xolacerChat] Stream user deletion failed for ${args.profileId}; retry manually`,
				error
			);
		}
		return null;
	},
	returns: v.null(),
});
