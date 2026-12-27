import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
	restConversation,
	statusOf,
	wakeConversation,
} from "../chat/core/lifecycle";
import { addEvent } from "../chat/core/timeline";

/**
 * Moves a pair's own row and its conversation in the core together (ADR 0015), for old builds and
 * new alike, whether or not Chat v1 is on. A row with no `conversationId` is a chat on Stream
 * alone, and moves alone. Where the core stands there already, nothing is said again: that mends
 * a pair whose two had come to disagree.
 */

type Row = Doc<"xolacer_conversations">;
type ConversationId = Id<"chat_conversations">;
interface Moved {
	/** Whoever did it. With nobody, it had gone quiet. */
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
		await say(ctx, conversationId, "rested", moved);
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
		}),
	});
	if (conversationId && (await statusOf(ctx, conversationId)) === "resting") {
		await wakeConversation(ctx, conversationId);
		await say(ctx, conversationId, "picked_back_up", moved);
	}
}
