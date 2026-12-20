import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const MODERATION_BATCH_SIZE = 100;

export async function purgeModerationEvents(
	ctx: MutationCtx,
	conversationId: Id<"xolacer_conversations">
): Promise<boolean> {
	const events = await ctx.db
		.query("chat_moderation_events")
		.withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
		.take(MODERATION_BATCH_SIZE);
	for (const event of events) {
		await ctx.db.delete("chat_moderation_events", event._id);
	}
	return events.length === MODERATION_BATCH_SIZE;
}

export async function deleteConversationRow(
	ctx: MutationCtx,
	conversationId: Id<"xolacer_conversations">
): Promise<boolean> {
	if (await purgeModerationEvents(ctx, conversationId)) {
		return false;
	}
	await ctx.db.delete("xolacer_conversations", conversationId);
	return true;
}
