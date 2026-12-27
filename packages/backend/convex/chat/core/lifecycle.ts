import type { PaginationOptions } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { loadConversation } from "./timeline";
import { stopCounting } from "./unread";

/**
 * Where a conversation stands, once its kind has decided (ADR 0015): the kind moves its own row
 * in the same mutation, and writes the event that says so. What was still being checked before
 * delivery is refused as it is decided on (`core/delivery.ts`).
 */

type ConversationId = Id<"chat_conversations">;
type Conversation = Doc<"chat_conversations">;

/** Nobody can write here until it is picked back up. What is unread still counts. */
export const restConversation = (ctx: MutationCtx, id: ConversationId) =>
	ctx.db.patch("chat_conversations", id, { status: "resting" });

/** Both can write again. Who archived it, and what is unread, stays as it was. */
export const wakeConversation = (ctx: MutationCtx, id: ConversationId) =>
	ctx.db.patch("chat_conversations", id, { status: "open" });

/** Over: both can still read it, and it counts on nobody's badge. */
export async function endConversation(
	ctx: MutationCtx,
	id: ConversationId,
	now: number
): Promise<void> {
	await ctx.db.patch("chat_conversations", id, {
		closedAt: now,
		status: "closed",
	});
	await stopCounting(ctx, id);
}

/** Whether a message is being checked right now: what is quiet to both isn't to its author. */
async function hasOneBeingChecked(
	ctx: QueryCtx,
	conversationId: ConversationId
): Promise<boolean> {
	const waiting = await ctx.db
		.query("chat_items")
		.withIndex("by_conversation_state_and_seq", (q) =>
			q.eq("conversationId", conversationId).eq("state", "pending")
		)
		.first();
	return waiting !== null;
}

/**
 * The open conversations of a kind with nothing new since `before`, the quietest first. New is a
 * released message, or its being opened or picked back up; nothing else moves `lastItemAt` while
 * it is open.
 */
export async function quietSince(
	ctx: QueryCtx,
	kind: Conversation["kind"],
	before: number,
	paginationOpts: PaginationOptions
): Promise<{ cursor: string; ids: ConversationId[]; isDone: boolean }> {
	const { continueCursor, isDone, page } = await ctx.db
		.query("chat_conversations")
		.withIndex("by_kind_status_and_lastItemAt", (q) =>
			q.eq("kind", kind).eq("status", "open").lte("lastItemAt", before)
		)
		.paginate(paginationOpts);
	const ids: ConversationId[] = [];
	for (const { _id } of page) {
		if (!(await hasOneBeingChecked(ctx, _id))) {
			ids.push(_id);
		}
	}
	return { cursor: continueCursor, ids, isDone };
}

/** Where it stands now. */
export const statusOf = async (
	ctx: QueryCtx,
	id: ConversationId
): Promise<Conversation["status"]> => (await loadConversation(ctx, id)).status;

/** When something last happened there that both were told of. */
export const lastItemAtOf = async (
	ctx: QueryCtx,
	id: ConversationId
): Promise<number> => (await loadConversation(ctx, id)).lastItemAt;
