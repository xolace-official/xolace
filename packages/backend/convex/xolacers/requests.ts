import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { requireAdult } from "../age/gate";
import { hasBlocked } from "../chat/core/blocks";
import { readerOf, requireChat } from "../chat/live";
import { requireNoSanction, requireUnlocked } from "../chat/policy";
import { camperName, camperTagOf, DELETED_NAME } from "../lib/camperTag";
import { requestExpiresAt, requestLapsed } from "../lib/conversationGating";
import { queryNowArg, serverNow } from "../lib/queryClock";
import { ERROR_CODES } from "../lib/shared";
import {
	captureRequestAccepted,
	closeWaiting,
	declineWaiting,
	wasDeclined,
} from "./answer";
import { sendRequest } from "./ask";
import { seekerSide, standingToAsk, xolacerSide } from "./askable";
import { openLimitReached } from "./limits";
import { notifyConversation } from "./notify";
import {
	catalogAvatar,
	getXolacerProfileByProfileId,
	isPaused,
	loadPairRows,
	xolacerOpenTo,
} from "./read";
import { canStillTalk, isXolacerNow, NOT_ASKED, refusal } from "./standing";
import { startConversation } from "./start";

type Chat = Doc<"xolacer_conversations">;
type ProfileId = Id<"emotional_profiles">;

const gone = () =>
	refusal(ERROR_CODES.chatRequestGone, "This request can't be answered");

const requestArgs = {
	clerkUserId: v.optional(v.string()),
	xolacerProfileId: v.id("emotional_profiles"),
};

/**
 * Asks a Xolacer for a chat, which sends them nothing but that. On a pair that has a chat it asks
 * for that one again, also while it rests. Asked already, or talking: the same id, and nothing
 * else happens. `clerkUserId`: who the phone asked as (`requireChat`).
 */
export const request = internalMutation({
	args: requestArgs,
	handler: async (ctx, { clerkUserId, xolacerProfileId }) => {
		const { profile, user } = await requireChat(ctx, clerkUserId);
		const profileId = profile._id;
		if (profileId === xolacerProfileId) {
			throw refusal(ERROR_CODES.chatAskSelf, "That's your own profile");
		}
		const now = Date.now();
		const { forward: chat } = await loadPairRows(
			ctx,
			profileId,
			xolacerProfileId
		);
		const standing = standingToAsk(
			await seekerSide(ctx, profileId, now),
			await xolacerSide(
				ctx,
				await getXolacerProfileByProfileId(ctx, xolacerProfileId),
				{ now, profileId: xolacerProfileId }
			),
			chat
		);
		if (standing.state === "live") {
			return standing.chat._id;
		}
		await requireAdult(ctx, { profile, user }, "ask", now);
		if (standing.state === "can") {
			await requireUnlocked(ctx, chat?.conversationId);
			return await sendRequest(ctx, { ...standing, now, profileId });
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
 * `request` now or never. A phone that loses its connection on the way sends a mutation again
 * once it is back, however much later. An action fails instead, so nobody is asked by surprise.
 */
export const requestNow = action({
	args: requestArgs,
	handler: async (ctx, args): Promise<Chat["_id"]> =>
		await ctx.runMutation(internal.xolacers.requests.request, args),
	returns: v.id("xolacer_conversations"),
});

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
		if (!requestLapsed(row, now) && (await canStillTalk(ctx, row))) {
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

const answeredValidator = v.object({
	answer: v.union(v.literal("declined"), v.literal("expired")),
	avatarUrl: v.optional(v.string()),
	/** Whether the Xolacer's page is there to open. It isn't after a block, and never says so. */
	canOpen: v.boolean(),
	/** The Xolacer's account is deleted: `name` says that, and is no one's to say in a sentence. */
	deleted: v.optional(v.boolean()),
	name: v.string(),
	requestId: v.id("xolacer_conversations"),
	/** A phone has said it was shown (`answersShown`). */
	shown: v.boolean(),
	xolacerProfileId: v.id("emotional_profiles"),
});

async function xolacerIn(
	ctx: QueryCtx,
	{ _id, xolacerDeletedAt, xolacerProfileId }: Chat
) {
	if (xolacerDeletedAt !== undefined) {
		return {
			deleted: true,
			name: DELETED_NAME,
			requestId: _id,
			xolacerProfileId,
		};
	}
	const xolacer = await getXolacerProfileByProfileId(ctx, xolacerProfileId);
	return {
		avatarUrl: xolacer?.photoUrl,
		name: xolacer?.displayName ?? "Xolacer",
		requestId: _id,
		xolacerProfileId,
	};
}

/** How long an answer nobody opened stays, once it was shown. */
const SHOWN_FOR_MS = 24 * 60 * 60 * 1000;

async function outgoingFrom(
	ctx: QueryCtx,
	userProfileId: ProfileId,
	now: number
) {
	const outgoing: Infer<typeof outgoingValidator>[] = [];
	const answered: Infer<typeof answeredValidator>[] = [];
	const addAnswer = async (
		row: Chat,
		answer: Infer<typeof answeredValidator>["answer"]
	) => {
		const { answerShownAt, xolacerProfileId } = row;
		if (
			(answerShownAt !== undefined && answerShownAt + SHOWN_FOR_MS <= now) ||
			(await hasBlocked(ctx, userProfileId, xolacerProfileId))
		) {
			return;
		}
		const page = await xolacerOpenTo(ctx, userProfileId, xolacerProfileId);
		answered.push({
			...(await xolacerIn(ctx, row)),
			answer,
			canOpen:
				page !== null &&
				row.xolacerDeletedAt === undefined &&
				!isPaused(page) &&
				(await isXolacerNow(ctx, xolacerProfileId)) &&
				!(await hasBlocked(ctx, xolacerProfileId, userProfileId)),
			shown: answerShownAt !== undefined,
		});
	};
	for await (const row of ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) =>
			q.eq("userProfileId", userProfileId).eq("status", "requested")
		)) {
		if (requestLapsed(row, now)) {
			await addAnswer(row, "expired");
		} else if (row.xolacerDeletedAt === undefined) {
			// Of a Xolacer who is gone nobody waits: the no comes with the end of their chat.
			outgoing.push({
				...(await xolacerIn(ctx, row)),
				requestExpiresAt: requestExpiresAt(row),
				requestedAt: row.requestedAt,
			});
		}
	}
	for await (const row of ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_unseenAnswer", (q) =>
			q.eq("userProfileId", userProfileId).gt("unseenAnswer", undefined)
		)) {
		if (row.unseenAnswer) {
			await addAnswer(row, row.unseenAnswer);
		}
	}
	return { answered, outgoing };
}

/**
 * The requests waiting: to the caller as a Xolacer, the first to lapse first, and from them. One
 * that has lapsed is in neither, swept or not, by the server's clock: with those that got a no, it
 * is `answered`, until the caller has seen it. `now` only runs it again.
 */
export const requests = query({
	args: { now: queryNowArg },
	handler: async (ctx) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return { answered: [], incoming: [], outgoing: [] };
		}
		const { profile, user } = caller;
		const now = serverNow();
		return {
			incoming: user.isXolacer ? await incomingFor(ctx, profile._id, now) : [],
			...(await outgoingFrom(ctx, profile._id, now)),
		};
	},
	returns: v.object({
		answered: v.array(answeredValidator),
		incoming: v.array(incomingValidator),
		outgoing: v.array(outgoingValidator),
	}),
});

/** The caller's request that got a no or no answer, as its row says it. Null while it waits. */
async function answeredFor(
	ctx: MutationCtx,
	requestId: Chat["_id"],
	profileId: ProfileId
): Promise<Chat | null> {
	const row = await ctx.db.get("xolacer_conversations", requestId);
	if (row?.userProfileId !== profileId) {
		return null;
	}
	if (row.status === "requested" && requestLapsed(row, Date.now())) {
		// Ahead of the sweep, without its push: they have just been told.
		await closeWaiting(ctx, row, { closedReason: "expired" });
		return await ctx.db.get("xolacer_conversations", requestId);
	}
	return row.unseenAnswer ? row : null;
}

const seenArgs = {
	/** Who the phone showed it to (`requireChat`). */
	clerkUserId: v.optional(v.string()),
};

/** These answers were on the seeker's screen. Each stays a day from the first time. */
export const answersShown = mutation({
	args: { ...seenArgs, requestIds: v.array(v.id("xolacer_conversations")) },
	handler: async (ctx, { clerkUserId, requestIds }) => {
		const { profile } = await requireChat(ctx, clerkUserId);
		for (const requestId of requestIds) {
			const row = await answeredFor(ctx, requestId, profile._id);
			if (row && row.answerShownAt === undefined) {
				await ctx.db.patch("xolacer_conversations", requestId, {
					answerShownAt: Date.now(),
				});
			}
		}
		return null;
	},
	returns: v.null(),
});

/** The seeker has opened an answer, and it goes. */
export const answerSeen = mutation({
	args: { ...seenArgs, requestId: v.id("xolacer_conversations") },
	handler: async (ctx, { clerkUserId, requestId }) => {
		const { profile } = await requireChat(ctx, clerkUserId);
		if (await answeredFor(ctx, requestId, profile._id)) {
			await ctx.db.patch("xolacer_conversations", requestId, {
				answerShownAt: undefined,
				unseenAnswer: undefined,
			});
		}
		return null;
	},
	returns: v.null(),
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
		// The deletion of an account came to it, also of one that was signed in to again.
		chat.erasingSince !== undefined ||
		requestLapsed(chat, now) ||
		!user.isXolacer ||
		isPaused(await getXolacerProfileByProfileId(ctx, profile._id)) ||
		!(await canStillTalk(ctx, chat))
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
		await requireUnlocked(ctx, chat.conversationId);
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
			restingReason: undefined,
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
		if (found?.xolacerProfileId === profile._id && wasDeclined(found)) {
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
