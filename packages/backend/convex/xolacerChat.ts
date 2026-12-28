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
import { blockedBetween, hasBlocked, takeAccess } from "./chat/core/blocks";
import { lastItemAtOf } from "./chat/core/lifecycle";
import { chatLive } from "./chat/live";
import {
	createXolacerChannel,
	deleteStreamUser,
	freezeStreamChannel,
	getStreamApiKey,
	mintUserToken,
	upsertStreamUsers,
} from "./integrations/stream";
import { requireAuth } from "./lib/auth";
import { camperName, camperTagOf, GENERIC_CAMPER_NAME } from "./lib/camperTag";
import {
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
	isArchivedFor,
	isBlocked,
	isPairBlocked,
	presenceDisclosed,
} from "./lib/conversationGating";
import { chatMoved, streamGone } from "./lib/oldChat";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { specialtyValidator } from "./lib/specialties";
import {
	XOLACE_BROADCAST_CHANNEL_TYPE,
	XOLACE_CHANNEL_ID,
} from "./lib/streamSetup";
import { conversationRoleValidator } from "./lib/validators";
import {
	meetsRatingFloor,
	rankSuggestionCandidates,
} from "./lib/xolacerSuggestion";
import { presentProfileIds } from "./presence";
import { captureRequestAccepted, declineWaiting } from "./xolacers/answer";
import { askStanding, openOrWaiting, sendRequest } from "./xolacers/ask";
import { ensureCamperName } from "./xolacers/camperNames";
import { openLimitReached } from "./xolacers/limits";
import { blockPair, restChat, wakeChat } from "./xolacers/moves";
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
import { notifyConversation } from "./xolacers/notify";
import {
	catalogAvatar,
	chatEnabled,
	closedReasonValidator,
	countOpen,
	findRating,
	getXolacerProfileByProfileId,
	loadPairBlocked,
	loadPairRows,
	otherIn,
	publicRating,
	roleIn,
	sideOf,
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
import { isXolacerNow } from "./xolacers/standing";
import { startConversation } from "./xolacers/start";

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

const RESTING_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

const MAX_SUGGESTION_CANDIDATES = 200;

function camperNameOf(conversation: Doc<"xolacer_conversations">) {
	return camperName(camperTagOf(conversation));
}

async function requireOpenSlot(
	ctx: QueryCtx,
	party: "seeker" | "xolacer",
	profileId: Id<"emotional_profiles">
) {
	const max = await openLimitReached(ctx, party, profileId);
	if (max !== null) {
		throw new ConvexError({ code: "open_conversation_limit", max, party });
	}
}

/** Why the caller isn't in this chat, or how they are. */
async function participantIn(
	ctx: QueryCtx,
	conversationId: Id<"xolacer_conversations">
) {
	const { user, profile } = await requireAuth(ctx);
	const conversation = await ctx.db.get(
		"xolacer_conversations",
		conversationId
	);
	if (!conversation) {
		return "Conversation not found";
	}
	const role = await sideOf(ctx, conversation, profile._id);
	if (!role) {
		return "Conversation does not belong to this user";
	}
	return { conversation, profile, role, user };
}

async function requireConversationParticipant(
	ctx: QueryCtx,
	conversationId: Id<"xolacer_conversations">
) {
	const participant = await participantIn(ctx, conversationId);
	if (typeof participant === "string") {
		throw new Error(participant);
	}
	return participant;
}

/**
 * Feature + role status for the Connect tab. Null-safe when disabled.
 *
 * @deprecated Call `chat/reads:status`, or `xolacers/myProfile:myProfile` for a Xolacer's own.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): only builds on Stream ask it.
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
		// Chat v1 has no page for one: builds on Stream are told what they always were.
		if (chatLive() && !(await isXolacerNow(ctx, xolacer.emotionalProfileId))) {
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

/** `chatV1`: whether the build asking has Chat v1. It is offered nobody it couldn't then ask. */
async function eligibleSuggestions(
	ctx: QueryCtx,
	{ chatV1, sessionId }: { chatV1: boolean; sessionId: Id<"sessions"> }
) {
	if (!chatEnabled() || chatV1 !== chatLive()) {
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
	handler: async (ctx, { sessionId }) =>
		(await eligibleSuggestions(ctx, { chatV1: false, sessionId }))
			?.candidates[0] ?? null,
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
	args: {
		/** Absent from a suggestion that began before the deploy with Chat v1's. */
		chatV1: v.optional(v.boolean()),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { chatV1 = false, sessionId }) =>
		await eligibleSuggestions(ctx, { chatV1, sessionId }),
	returns: v.union(
		v.null(),
		v.object({
			candidates: v.array(suggestionValidator),
			emotionalProfileId: v.id("emotional_profiles"),
			rawInput: v.optional(v.string()),
		})
	),
});

/** @deprecated Call `chat/reads:inbox`. */
// DEPRECATED(remove-after: app >= first version with Chat v1): replaced by chat/reads.inbox.
export const myConversations = query({
	args: {},
	handler: async (ctx) => {
		const { user, profile } = await requireAuth(ctx);

		// Announcements alone, once chat has moved: they go on until Stream is deleted.
		const pairsEnabled = chatEnabled() && !chatLive();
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
			if (
				conversation.deletedByXolacer ||
				!(await sideOf(ctx, conversation, profile._id))
			) {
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

/** @deprecated Call `chat/reads:thread`. */
// DEPRECATED(remove-after: app >= first version with Chat v1): replaced by chat/reads.thread.
export const getConversation = query({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			return null;
		}
		const participant = await participantIn(ctx, args.conversationId);
		if (typeof participant === "string") {
			// Not refused: in every shipped build that takes the whole app down, where null has its
			// own screen, also for a chat that is open as it is taken from them.
			return null;
		}
		const { profile, conversation, role } = participant;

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
		// A block is told only to whoever made it. Every shipped build shows the two alike.
		const hidesBlock =
			isBlocked(conversation.closedReason) &&
			!(await hasBlocked(ctx, profile._id, counterpartProfileId));

		return {
			canRate: canRate(conversation, role),
			closedReason: hidesBlock
				? ("xolacer_left" as const)
				: conversation.closedReason,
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

/**
 * @deprecated Call `xolacers/requests:request`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/requests.request.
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
		if (chatLive()) {
			throw chatMoved();
		}
		const { profile, user } = await requireAuth(ctx);
		if (profile._id === args.xolacerProfileId) {
			throw new Error("Cannot request a conversation with yourself");
		}

		const now = Date.now();
		const pair = await loadPairRows(ctx, profile._id, args.xolacerProfileId);
		if (!openOrWaiting(pair.forward, now)) {
			await requireAdult(
				ctx,
				{ profile, user },
				seekerWhenUnknown(args.clientVersion),
				now
			);
		}
		const standing = await askStanding(ctx, pair, {
			now,
			profileId: profile._id,
			xolacerProfileId: args.xolacerProfileId,
		});
		switch (standing.state) {
			case "can":
				return await sendRequest(ctx, {
					...standing,
					now,
					profileId: profile._id,
				});
			case "live":
				return standing.chat._id;
			case "resting":
				await requireOpenSlot(ctx, "seeker", profile._id);
				await wakeChat(ctx, standing.chat, { by: profile._id, now });
				return standing.chat._id;
			case "not_taking":
				throw new Error("This xolacer is not taking conversations right now");
			case "blocked":
			case "left":
				throw new Error("This conversation can no longer be reopened");
			case "cooldown":
				throw new ConvexError({
					code: "decline_cooldown",
					until: standing.until,
				});
			case "pending_limit":
				throw new ConvexError({
					code: "pending_request_limit",
					max: standing.max,
				});
			default:
				throw new ConvexError({
					code: "open_conversation_limit",
					max: standing.max,
					party: "seeker",
				});
		}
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

export const markAccepted = internalMutation({
	args: {
		conversationId: v.id("xolacer_conversations"),
		streamChannelId: v.string(),
	},
	handler: async (ctx, args) => {
		// The switch may flip between `acceptRequest`'s check and here.
		if (chatLive()) {
			throw chatMoved();
		}
		const conversation = await ctx.db.get(
			"xolacer_conversations",
			args.conversationId
		);
		if (conversation?.status !== "requested") {
			return;
		}
		await requireOpenSlot(ctx, "xolacer", conversation.xolacerProfileId);
		await requireOpenSlot(ctx, "seeker", conversation.userProfileId);
		const now = Date.now();
		await ctx.db.patch("xolacer_conversations", args.conversationId, {
			acceptedAt: now,
			lastMessageAt: now,
			requestExpiresAt: undefined,
			restingReason: undefined,
			status: "open",
			streamChannelId: args.streamChannelId,
		});
		// Whether or not Chat v1 is on: nobody is shown the core until it is.
		await startConversation(ctx, conversation, now);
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
 *
 * @deprecated Call `xolacers/requests:accept`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/requests.accept.
export const acceptRequest = action({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		if (chatLive()) {
			throw chatMoved();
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

/**
 * @deprecated Call `xolacers/requests:decline`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/requests.decline.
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
		await declineWaiting(ctx, conversation);
		return null;
	},
	returns: v.null(),
});

/**
 * Wrap an open conversation up early — the same `resting` transition the quiet
 * sweep reaches on its own, taken deliberately. Nothing new is locked down: the
 * seeker can still read and send exactly as on a swept row, and either side can
 * pick it back up through `resumeConversation`.
 *
 * @deprecated Call `xolacers/lifecycle:rest`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/lifecycle.rest.
export const restConversation = mutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { conversation, profile, role } =
			await requireConversationParticipant(ctx, args.conversationId);
		if (!canManualRest(conversation, role)) {
			throw new Error("This conversation can't be closed");
		}
		await restChat(ctx, conversation, { by: profile._id, now: Date.now() });
		return null;
	},
	returns: v.null(),
});

/**
 * Hide this row from my own list. Either role, any status.
 *
 * @deprecated Call `chat/states:archive`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): replaced by chat/states.archive.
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

/**
 * The undo, from the Archived view. Clears only this viewer's stamp.
 *
 * @deprecated Call `chat/states:unarchive`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): replaced by chat/states.unarchive.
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
 *
 * @deprecated Nothing takes its place: Chat v1 lists no declined or expired request.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): only builds on Stream list these.
export const deleteConversation = mutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		const { conversation, profile, role } =
			await requireConversationParticipant(ctx, args.conversationId);
		if (!canDelete(conversation)) {
			throw new Error("This conversation can't be deleted");
		}
		const mine =
			role === "user" ? { deletedByUser: true } : { deletedByXolacer: true };
		if (
			bothPartiesDeleted({ ...conversation, ...mine }) &&
			// The row is what leads to a pair's one conversation (ADR 0015), so it outlives this.
			!conversation.conversationId
		) {
			await purgeModerationEvents(ctx, args.conversationId);
			await ctx.db.delete("xolacer_conversations", args.conversationId);
			return null;
		}
		await ctx.db.patch("xolacer_conversations", args.conversationId, mine);
		if (conversation.conversationId) {
			await takeAccess(ctx, conversation.conversationId, profile._id);
		}
		return null;
	},
	returns: v.null(),
});

export const markBlocked = internalMutation({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		const { conversation, profile } = await requireConversationParticipant(
			ctx,
			args.conversationId
		);
		const blocker = profile._id;
		const blocked = otherIn(conversation, blocker);
		await blockPair(ctx, { blocked, blocker, now: Date.now() });
		return null;
	},
	returns: v.null(),
});

/** How long until each next try to freeze a blocked chat's channel. */
const FREEZE_AGAIN_MS = [5000, 60_000, 10 * 60_000, 60 * 60_000];

/** Freezes a blocked chat's channel, or tries again later. `tries`: how many failed. */
export const freezeBlocked = internalAction({
	args: { channelId: v.string(), tries: v.number() },
	handler: async (ctx, { channelId, tries }) => {
		if (streamGone()) {
			return null;
		}
		try {
			await freezeStreamChannel(channelId);
		} catch {
			const wait = FREEZE_AGAIN_MS[tries];
			if (wait === undefined) {
				// Never the error: Stream's names the channel, which is the chat's id.
				console.error("[xolacerChat] a blocked chat wasn't frozen on Stream");
				return null;
			}
			await ctx.scheduler.runAfter(wait, internal.xolacerChat.freezeBlocked, {
				channelId,
				tries: tries + 1,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Block the other party: every chat the pair holds closes, on the core too, and their Stream
 * channels freeze right after (`blockPair`). The block holds though Stream fails, which the server
 * tries again: the chat has left the list of the one who blocked, so they can't. There is no
 * unblock.
 *
 * @deprecated Call `xolacers/lifecycle:block`.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/lifecycle.block.
export const blockConversation = action({
	args: { conversationId: v.id("xolacer_conversations") },
	handler: async (ctx, args) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		await ctx.runMutation(internal.xolacerChat.markBlocked, {
			conversationId: args.conversationId,
		});
		return null;
	},
	returns: v.null(),
});

/** @deprecated Call `xolacers/lifecycle:pickBackUp`. */
// DEPRECATED(remove-after: app >= first version with Chat v1): moved to xolacers/lifecycle.pickBackUp.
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
		if (chatLive()) {
			throw chatMoved();
		}
		const { conversation, profile, role, user } =
			await requireConversationParticipant(ctx, args.conversationId);
		if (conversation.status !== "resting") {
			return { resumed: conversation.status === "open" };
		}
		// A no to asking again used to close the chat, and rests it now (`xolacers/answer.ts`).
		if (declineCooldownUntil(conversation, Date.now()) !== undefined) {
			return { resumed: false };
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
		const { userProfileId, xolacerProfileId } = conversation;
		if (
			(await loadPairBlocked(ctx, userProfileId, xolacerProfileId)) ||
			(await blockedBetween(ctx, userProfileId, xolacerProfileId))
		) {
			return { resumed: false };
		}
		await requireOpenSlot(ctx, "seeker", userProfileId);
		const now = Date.now();
		await wakeChat(ctx, conversation, { by: profile._id, now });
		await ctx.db.patch("xolacer_conversations", args.conversationId, {
			lastMessageAt: now,
		});
		return { resumed: true };
	},
	returns: v.object({ resumed: v.boolean() }),
});

/**
 * Client calls this after each sent message; drives the resting sweep.
 *
 * @deprecated Nothing takes its place: the core keeps when a chat last spoke.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): only builds on Stream send there.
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

		// Once chat has moved, only the two old builds that still write there are left on Stream. What
		// they say is counted, and checked for a crisis, but no longer pushed.
		if (conversation.status !== "open" || chatLive()) {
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
 *
 * @deprecated Its place in Chat v1 is `xolacers/lifecycle` (#1314).
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): moves to xolacers/lifecycle with #1314.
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
		// Also where one blocked the other, which is never said.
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

/**
 * Mint the Stream user token for the authenticated user.
 *
 * @deprecated Chat v1 has no use for Stream.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): only builds on Stream need one.
export const getStreamToken = action({
	args: {},
	handler: async (ctx) => {
		if (!chatEnabled()) {
			throw new Error("Xolacer chat is not available");
		}
		if (streamGone()) {
			throw chatMoved();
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
	// Nobody here can be asked from a build that calls this, once chat has moved.
	handler: async (ctx) => (chatLive() ? [] : await directoryCore(ctx)),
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

		// Chat v1 writes no `lastMessageAt`: a chat accepted there isn't quiet for having none, and
		// one from Stream may be talking there. While v1 is live, resting is its own to do (#1311).
		const quiet = chatLive()
			? []
			: await ctx.db
					.query("xolacer_conversations")
					.withIndex("by_status_and_lastMessageAt", (q) =>
						q
							.eq("status", "open")
							.gt("lastMessageAt", 0)
							.lt("lastMessageAt", now - RESTING_AFTER_MS)
					)
					.take(100);
		for (const conversation of quiet) {
			const { conversationId } = conversation;
			// It may have been talking in the new chat until that was turned off.
			const last = conversationId && (await lastItemAtOf(ctx, conversationId));
			if (last && last >= now - RESTING_AFTER_MS) {
				// Out of the way of the others, until it has been quiet since then too.
				await ctx.db.patch("xolacer_conversations", conversation._id, {
					lastMessageAt: last,
				});
			} else {
				await restChat(ctx, conversation, { now });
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
		if (streamGone()) {
			return null;
		}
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
