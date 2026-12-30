import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";

const PURGE_BATCH = 100;
/** Of what holds a message's words, at up to 100,000 bytes each. */
const WORDS_BATCH = 25;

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
		.take(WORDS_BATCH);
	for (const item of items) {
		await ctx.db.delete("chat_items", item._id);
	}
	const edits = await ctx.db
		.query("chat_edits")
		.withIndex("by_conversation_profile_and_open", (q) =>
			q.eq("conversationId", conversationId)
		)
		.take(WORDS_BATCH);
	for (const edit of edits) {
		await ctx.db.delete("chat_edits", edit._id);
	}
	const removed = await ctx.db
		.query("chat_removed_text")
		.withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
		.take(WORDS_BATCH);
	for (const text of removed) {
		await ctx.db.delete("chat_removed_text", text._id);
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
	const reactions = await ctx.db
		.query("chat_reactions")
		.withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
		.take(PURGE_BATCH);
	for (const reaction of reactions) {
		await ctx.db.delete("chat_reactions", reaction._id);
	}
	const receipts = await ctx.db
		.query("chat_receipts")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId)
		)
		.take(PURGE_BATCH);
	for (const receipt of receipts) {
		await ctx.db.delete("chat_receipts", receipt._id);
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
	const typing = await ctx.db
		.query("chat_typing")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId)
		)
		.take(PURGE_BATCH);
	for (const row of typing) {
		await ctx.db.delete("chat_typing", row._id);
	}
	if (
		[items, edits, removed].some((rows) => rows.length === WORDS_BATCH) ||
		[members, reactions, receipts, states, typing].some(
			(rows) => rows.length === PURGE_BATCH
		)
	) {
		return false;
	}
	await ctx.db.delete("chat_conversations", conversationId);
	return true;
}

/** Account deletion: the blocks this person made and those on them. True while more remain. */
export async function drainChatBlocks(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const made = await ctx.db
		.query("chat_blocks")
		.withIndex("by_blocker_and_blocked", (q) =>
			q.eq("blockerProfileId", profileId)
		)
		.take(PURGE_BATCH);
	const onThem = await ctx.db
		.query("chat_blocks")
		.withIndex("by_blocked_and_blocker", (q) =>
			q.eq("blockedProfileId", profileId)
		)
		.take(PURGE_BATCH);
	for (const block of [...made, ...onThem]) {
		await ctx.db.delete("chat_blocks", block._id);
	}
	return [made, onThem].some((rows) => rows.length === PURGE_BATCH);
}
