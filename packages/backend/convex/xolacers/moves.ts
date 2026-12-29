import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { addBlock, takeAccess } from "../chat/core/blocks";
import { flippedAt } from "../chat/core/cutover";
import {
	endConversation,
	restConversation,
	statusOf,
	wakeConversation,
} from "../chat/core/lifecycle";
import { addEvent } from "../chat/core/timeline";
import { chatLive } from "../chat/live";
import {
	isBlocked,
	isPairBlocked,
	requestLapsed,
} from "../lib/conversationGating";
import { captureXolacerChat } from "./analytics";
import { notifyConversation } from "./notify";
import { blockedOnStream, loadPairRows } from "./read";

/**
 * Moves a pair's own row and its conversation in the core together (ADR 0015), for old builds and
 * new alike, whether or not Chat v1 is on. A row with no `conversationId` is a chat on Stream
 * alone, and moves alone. Where the core stands there already, nothing is said again: that mends
 * a pair whose two had come to disagree.
 */

type Row = Doc<"xolacer_conversations">;
type ConversationId = Id<"chat_conversations">;
interface Moved {
	/** Whoever did it. With nobody, it had gone quiet, or ended in a way nobody is told of. */
	by?: Id<"emotional_profiles">;
	now: number;
}

/** What a build that doesn't know the event shows for it. */
const SAID = {
	ended: "This chat has ended",
	picked_back_up: "This chat was picked back up",
	rested: "This chat is resting",
} as const;

export const say = (
	ctx: MutationCtx,
	conversationId: ConversationId,
	kind: keyof typeof SAID,
	{ by, now }: Moved
) =>
	addEvent(ctx, {
		conversationId,
		event: { actorProfileId: by, kind },
		fallbackText: SAID[kind],
		now,
	});

/** The core's side of a rest, for a caller that moves the row itself. */
export async function restCore(
	ctx: MutationCtx,
	conversationId: ConversationId,
	moved: Moved
) {
	if ((await statusOf(ctx, conversationId)) === "open") {
		await restConversation(ctx, conversationId);
		// To both it ended already.
		if (!(await blockedOnStream(ctx, conversationId))) {
			await say(ctx, conversationId, "rested", moved);
		}
	}
}

export async function restChat(ctx: MutationCtx, row: Row, moved: Moved) {
	await ctx.db.patch("xolacer_conversations", row._id, {
		closedReason: undefined,
		restingReason: moved.by ? "manual" : "quiet",
		status: "resting",
	});
	if (row.conversationId) {
		await restCore(ctx, row.conversationId, moved);
	}
}

/** Opens a resting chat again. Whether they may, and have room for it, is the caller's to check. */
export async function wakeChat(ctx: MutationCtx, row: Row, moved: Moved) {
	const { conversationId } = row;
	await ctx.db.patch("xolacer_conversations", row._id, {
		restingReason: undefined,
		status: "open",
		...(conversationId && {
			closedReason: undefined,
			// The wait was for this Xolacer's yes, or it is over.
			declinedAt: undefined,
			requestExpiresAt: undefined,
			unseenAnswer: undefined,
		}),
	});
	if (conversationId && (await statusOf(ctx, conversationId)) === "resting") {
		await wakeConversation(ctx, conversationId);
		const itemId = await say(ctx, conversationId, "picked_back_up", moved);
		if (moved.by && chatLive()) {
			await ctx.scheduler.runAfter(0, internal.xolacers.push.pickedBackUp, {
				by: moved.by,
				conversationId,
				itemId,
			});
		}
	}
}

/**
 * What a seeker is told of a request that waits as the Xolacer stops the chat for good: what any no
 * tells them, or that it ran out, once it has. A no then, or nothing at all, would give a block away.
 */
export const answerAsStopped = (row: Row, now: number) =>
	requestLapsed(row, now)
		? ({ push: "chat_expired", unseenAnswer: "expired" } as const)
		: ({ push: "chat_declined", unseenAnswer: "declined" } as const);

/** Tells them so, and gives what the row keeps of it. */
export async function refuseWaiting(ctx: MutationCtx, row: Row) {
	if (!(row.status === "requested" && chatLive())) {
		return {};
	}
	const { push, unseenAnswer } = answerAsStopped(row, Date.now());
	await notifyConversation(ctx, push, row._id, row.userProfileId);
	return { unseenAnswer };
}

/**
 * Who a block takes the chats from: the Xolacer, in the one where the seeker made it. Before Chat v1
 * first goes on, both, in either: the old list hides them, and they hold nothing to read.
 */
async function takeChats(
	ctx: MutationCtx,
	{
		blocked,
		blocker,
		forward,
		reverse,
	}: Record<"blocked" | "blocker", Id<"emotional_profiles">> &
		Record<"forward" | "reverse", Row | null>
) {
	if (chatLive() || (await flippedAt(ctx)) !== null) {
		if (forward?.conversationId) {
			await takeAccess(ctx, forward.conversationId, blocked);
		}
		return;
	}
	for (const row of [forward, reverse]) {
		if (row?.conversationId) {
			await takeAccess(ctx, row.conversationId, blocked);
			await takeAccess(ctx, row.conversationId, blocker);
		}
	}
}

/** An old build can still write in a channel there. Tried again while Stream fails. */
export const freezeOnStream = (ctx: MutationCtx, channelId: string) =>
	ctx.scheduler.runAfter(0, internal.xolacerChat.freezeBlocked, {
		channelId,
		tries: 0,
	});

/**
 * One person blocks the other, for good: every chat the two have ends, both ways round, and a
 * request waiting in one goes with it. The timeline says it ended, as after an End, a seeker
 * whose request goes is told so (`refuseWaiting`), and nothing else is told to anybody. Where the one who blocks is the seeker, the Xolacer loses the chat
 * too, also one that had ended already (`takeChats`). A channel they had on Stream freezes too, since an old
 * build can still write there: scheduled here, so that no block goes without it.
 */
export async function blockPair(
	ctx: MutationCtx,
	{
		blocked,
		blocker,
		now,
	}: Record<"blocked" | "blocker", Id<"emotional_profiles">> & { now: number }
) {
	if (!(await ctx.db.get("emotional_profiles", blocked))) {
		// Their account is deleted, and the chats with it ended. A block would outlive them.
		return;
	}
	const isNew = await addBlock(ctx, { blocked, blocker, now });
	const { forward, reverse } = await loadPairRows(ctx, blocker, blocked);
	// By a block on Stream: to both, what stands here ended already.
	const isOver = isPairBlocked(forward, reverse);
	for (const row of [forward, reverse]) {
		if (!row) {
			continue;
		}
		const { conversationId, streamChannelId } = row;
		if (streamChannelId) {
			await freezeOnStream(ctx, streamChannelId);
		}
		if (row.userProfileId === blocker && row.unseenAnswer) {
			// The block hides it from them, but may go before it: with the Xolacer's account.
			await ctx.db.patch("xolacer_conversations", row._id, {
				answerShownAt: undefined,
				unseenAnswer: undefined,
			});
		}
		if (!isBlocked(row.closedReason)) {
			await ctx.db.patch("xolacer_conversations", row._id, {
				closedReason: "blocked",
				status: "closed",
				...(row.xolacerProfileId === blocker &&
					(await refuseWaiting(ctx, row))),
				...(conversationId && {
					blockedByProfileId: blocker,
					requestExpiresAt: undefined,
					restingReason: undefined,
				}),
			});
		}
		if (conversationId && (await statusOf(ctx, conversationId)) !== "closed") {
			await endConversation(ctx, conversationId, now);
			if (!isOver) {
				await say(ctx, conversationId, "ended", { now });
			}
		}
	}
	await takeChats(ctx, { blocked, blocker, forward, reverse });
	if (isNew) {
		await captureXolacerChat(ctx, "chat_blocked", blocker, {});
	}
}
