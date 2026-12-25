import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";

const PURGE_BATCH = 100;

/** Deletes a conversation and all in it, a batch a call. False: call again for the rest. */
export async function purgeConversation(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">
): Promise<boolean> {
	const items = await ctx.db
		.query("chat_items")
		.withIndex("by_conversation_and_seq", (q) =>
			q.eq("conversationId", conversationId)
		)
		.take(PURGE_BATCH);
	for (const item of items) {
		await ctx.db.delete("chat_items", item._id);
	}
	const members = await ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId)
		)
		.take(PURGE_BATCH);
	for (const member of members) {
		await ctx.db.delete("chat_members", member._id);
	}
	const states = await ctx.db
		.query("chat_states")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId)
		)
		.take(PURGE_BATCH);
	for (const state of states) {
		await ctx.db.delete("chat_states", state._id);
	}
	if ([items, members, states].some((rows) => rows.length === PURGE_BATCH)) {
		return false;
	}
	await ctx.db.delete("chat_conversations", conversationId);
	return true;
}
