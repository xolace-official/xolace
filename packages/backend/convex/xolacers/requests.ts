import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { requireAdult } from "../age/gate";
import { blockedBetween } from "../chat/core/blocks";
import { requireChat } from "../chat/live";
import { isBanned } from "../chat/moderation/restrictions";
import { requireNoSanction } from "../chat/policy";
import { camperName, camperTagOf } from "../lib/camperTag";
import { queryNowArg, serverNow } from "../lib/queryClock";
import { ERROR_CODES, type ErrorCode } from "../lib/shared";
import { captureRequestAccepted, declineWaiting } from "./answer";
import {
	type AskStanding,
	askLimit,
	askStanding,
	openOrWaiting,
	sendRequest,
} from "./ask";
import { requestExpiresAt, requestLapsed } from "./expiry";
import { openLimitReached } from "./limits";
import { notifyConversation } from "./notify";
import {
	catalogAvatar,
	getXolacerProfileByProfileId,
	loadPairBlocked,
	loadPairRows,
} from "./read";
import { startConversation } from "./start";

type Chat = Doc<"xolacer_conversations">;
type ProfileId = Id<"emotional_profiles">;

const refusal = (
	code: ErrorCode,
	message: string,
	more: { max?: number; until?: number } = {}
) => new ConvexError({ code, message, ...more });

const gone = () =>
	refusal(ERROR_CODES.chatRequestGone, "This request can't be answered");

const NOT_ASKED = {
	blocked: [ERROR_CODES.chatNotTaking, "They aren't taking new chats now"],
	cooldown: [ERROR_CODES.chatAskCooldown, "You can ask them again later"],
	left: [ERROR_CODES.chatXolacerLeft, "This chat can't be opened again"],
	// The same as a block, so that neither gives the other away.
	not_taking: [ERROR_CODES.chatNotTaking, "They aren't taking new chats now"],
	pending_limit: [ERROR_CODES.chatPendingLimit, "You have requests waiting"],
	seeker_limit: [ERROR_CODES.chatSeekerLimit, "You have enough chats open"],
} as const satisfies Partial<
	Record<AskStanding["state"], readonly [ErrorCode, string]>
>;

const userOf = (ctx: QueryCtx, profileId: ProfileId) =>
	ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.unique();

/** Approved as a Xolacer, and neither suspended nor banned: their profile says none of it. */
async function isXolacerNow(ctx: QueryCtx, profileId: ProfileId) {
	const user = await userOf(ctx, profileId);
	return (
		user?.isXolacer === true &&
		user.accountStatus === "active" &&
		!(await isBanned(ctx, profileId))
	);
}

/**
 * Asks a Xolacer for a chat, which sends them nothing but that. On a pair that has a chat it asks
 * for that one again, also while it rests. Asked already, or talking: the same id, and nothing
 * else happens. `clerkUserId`: who the phone asked as (`requireChat`).
 */
export const request = mutation({
	args: {
		clerkUserId: v.optional(v.string()),
		xolacerProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { clerkUserId, xolacerProfileId }) => {
		const { profile, user } = await requireChat(ctx, clerkUserId);
		const profileId = profile._id;
		if (profileId === xolacerProfileId) {
			throw refusal(ERROR_CODES.chatAskSelf, "That's your own profile");
		}
		const now = Date.now();
		const pair = await loadPairRows(ctx, profileId, xolacerProfileId);
		const live = openOrWaiting(pair.forward, now);
		if (live) {
			return live._id;
		}
		await requireAdult(ctx, { profile, user }, "ask", now);
		await requireNoSanction(ctx, profileId, now);
		let standing = (await isXolacerNow(ctx, xolacerProfileId))
			? await askStanding(ctx, pair, { now, profileId, xolacerProfileId })
			: ({ state: "not_taking" } as const);
		if (standing.state === "resting") {
			standing = (await askLimit(ctx, profileId, now)) ?? {
				...standing,
				state: "can",
			};
		}
		if (standing.state === "can") {
			return await sendRequest(ctx, { ...standing, now, profileId });
		}
		if (standing.state === "live") {
			return standing.chat._id;
		}
		const [code, message] = NOT_ASKED[standing.state];
		throw refusal(code, message, {
			...("max" in standing ? { max: standing.max } : {}),
			...("until" in standing ? { until: standing.until } : {}),
		});
	},
	returns: v.id("xolacer_conversations"),
});

/**
 * Whether there is still someone to answer: neither blocked the other, and the seeker still has
 * chat. A Xolacer is told of none of it, only that the request is gone.
 */
async function canBeAnswered(
	ctx: QueryCtx,
	{ userProfileId, xolacerProfileId }: Chat
): Promise<boolean> {
	return !(
		(await userOf(ctx, userProfileId))?.accountStatus !== "active" ||
		(await isBanned(ctx, userProfileId)) ||
		(await loadPairBlocked(ctx, userProfileId, xolacerProfileId)) ||
		(await blockedBetween(ctx, userProfileId, xolacerProfileId))
	);
}

const waitingFields = {
	avatarUrl: v.optional(v.string()),
	name: v.string(),
	/** When it lapses: the phone shows how long is left. */
	requestExpiresAt: v.number(),
	requestedAt: v.number(),
	requestId: v.id("xolacer_conversations"),
};
const incomingValidator = v.object({
	...waitingFields,
	/** `suggestion`: Xolace had suggested what they listen to, after a session. */
	origin: v.union(v.literal("suggestion"), v.literal("direct")),
	/** Accepting opens the chat they already have. */
	talkedBefore: v.boolean(),
});
const outgoingValidator = v.object({
	...waitingFields,
	xolacerProfileId: v.id("emotional_profiles"),
});

/** The most requests shown to a Xolacer at once. More come up as these are answered. */
const MOST_INCOMING = 100;

async function incomingFor(
	ctx: QueryCtx,
	xolacerProfileId: ProfileId,
	now: number
) {
	const incoming: Infer<typeof incomingValidator>[] = [];
	for await (const row of ctx.db
		.query("xolacer_conversations")
		.withIndex("by_xolacer_and_status_and_requestExpiresAt", (q) =>
			q.eq("xolacerProfileId", xolacerProfileId).eq("status", "requested")
		)) {
		if (!requestLapsed(row, now) && (await canBeAnswered(ctx, row))) {
			incoming.push({
				avatarUrl: await catalogAvatar(ctx, row.userProfileId),
				name: camperName(camperTagOf(row)),
				origin: row.origin ?? "direct",
				requestExpiresAt: requestExpiresAt(row),
				requestedAt: row.requestedAt,
				requestId: row._id,
				talkedBefore: row.conversationId !== undefined,
			});
		}
		if (incoming.length === MOST_INCOMING) {
			break;
		}
	}
	// One made before `requestExpiresAt` was written comes first in the index, whatever its time.
	return incoming.sort((a, b) => a.requestExpiresAt - b.requestExpiresAt);
}

async function outgoingFrom(
	ctx: QueryCtx,
	userProfileId: ProfileId,
	now: number
) {
	const outgoing: Infer<typeof outgoingValidator>[] = [];
	for await (const row of ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) =>
			q.eq("userProfileId", userProfileId).eq("status", "requested")
		)) {
		if (requestLapsed(row, now)) {
			continue;
		}
		const xolacer = await getXolacerProfileByProfileId(
			ctx,
			row.xolacerProfileId
		);
		outgoing.push({
			avatarUrl: xolacer?.photoUrl,
			name: xolacer?.displayName ?? "Xolacer",
			requestExpiresAt: requestExpiresAt(row),
			requestedAt: row.requestedAt,
			requestId: row._id,
			xolacerProfileId: row.xolacerProfileId,
		});
	}
	return outgoing;
}

/**
 * The requests waiting: to the caller as a Xolacer, the first to lapse first, and from them. One
 * that has lapsed is in neither, swept or not, by the server's clock. `now` only runs it again.
 */
export const requests = query({
	args: { now: queryNowArg },
	handler: async (ctx) => {
		const { profile, user } = await requireChat(ctx);
		const now = serverNow();
		return {
			incoming: user.isXolacer ? await incomingFor(ctx, profile._id, now) : [],
			outgoing: await outgoingFrom(ctx, profile._id, now),
		};
	},
	returns: v.object({
		incoming: v.array(incomingValidator),
		outgoing: v.array(outgoingValidator),
	}),
});

/** The caller's request to answer: in time, and from someone who can be answered. */
async function requireWaiting(
	ctx: QueryCtx,
	chat: Chat | null,
	{
		now,
		profile,
		user,
	}: { now: number } & Pick<
		Awaited<ReturnType<typeof requireChat>>,
		"profile" | "user"
	>
): Promise<Chat> {
	if (
		chat?.xolacerProfileId !== profile._id ||
		chat.status !== "requested" ||
		requestLapsed(chat, now) ||
		!user.isXolacer ||
		!(await canBeAnswered(ctx, chat))
	) {
		throw gone();
	}
	return chat;
}

const answerArgs = {
	/** Who the phone answered as (`requireChat`). */
	clerkUserId: v.optional(v.string()),
	requestId: v.id("xolacer_conversations"),
};

/** A Xolacer says yes to a request, which opens the conversation. Again, it is the same one. */
export const accept = mutation({
	args: answerArgs,
	handler: async (ctx, { clerkUserId, requestId }) => {
		const { profile, user } = await requireChat(ctx, clerkUserId);
		const now = Date.now();
		const found = await ctx.db.get("xolacer_conversations", requestId);
		if (
			found?.xolacerProfileId === profile._id &&
			found.status === "open" &&
			found.conversationId
		) {
			return found.conversationId;
		}
		const chat = await requireWaiting(ctx, found, { now, profile, user });
		await requireAdult(ctx, { profile, user }, "allow", now);
		await requireNoSanction(ctx, profile._id, now);
		const theirs = await openLimitReached(ctx, "xolacer", profile._id);
		if (theirs !== null) {
			throw refusal(ERROR_CODES.chatXolacerFull, "You have enough chats open", {
				max: theirs,
			});
		}
		const seekers = await openLimitReached(ctx, "seeker", chat.userProfileId);
		if (seekers !== null) {
			throw refusal(
				ERROR_CODES.chatSeekerLimit,
				"They have enough chats open",
				{ max: seekers }
			);
		}
		await ctx.db.patch("xolacer_conversations", chat._id, {
			acceptedAt: now,
			requestExpiresAt: undefined,
			status: "open",
		});
		const conversationId = await startConversation(ctx, chat, now);
		await captureRequestAccepted(ctx, chat);
		const xolacer = await getXolacerProfileByProfileId(ctx, profile._id);
		// No id: a tap would open the chat by the request's, which is no conversation's (#1322).
		await notifyConversation(
			ctx,
			"chat_accepted",
			undefined,
			chat.userProfileId,
			xolacer?.displayName ?? "Xolacer"
		);
		return conversationId;
	},
	returns: v.id("chat_conversations"),
});

/** A Xolacer says no to a request. Said again, nothing more happens. */
export const decline = mutation({
	args: answerArgs,
	handler: async (ctx, { clerkUserId, requestId }) => {
		const { profile, user } = await requireChat(ctx, clerkUserId);
		const found = await ctx.db.get("xolacer_conversations", requestId);
		if (
			found?.xolacerProfileId === profile._id &&
			found.closedReason === "declined"
		) {
			return null;
		}
		await declineWaiting(
			ctx,
			await requireWaiting(ctx, found, { now: Date.now(), profile, user })
		);
		return null;
	},
	returns: v.null(),
});
