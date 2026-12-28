import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { flippedAt } from "./cutover";
import { stateFor } from "./unread";

/**
 * Brings a conversation up to what an old build has done since it was made, which the core isn't
 * told of: when they last talked, and who archived it. What they did in the new chat stands: the
 * time only goes forward, and once the switch has been on, who archived it is theirs alone.
 */
export async function catchUp(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">,
	{
		lastItemAt,
		members,
	}: {
		lastItemAt: number;
		members: Pick<Doc<"chat_states">, "archivedAt" | "profileId">[];
	}
): Promise<void> {
	const conversation = await ctx.db.get("chat_conversations", conversationId);
	if (!conversation) {
		return;
	}
	if (lastItemAt > conversation.lastItemAt) {
		await ctx.db.patch("chat_conversations", conversationId, { lastItemAt });
	}
	if ((await flippedAt(ctx)) !== null) {
		return;
	}
	for (const { archivedAt, profileId } of members) {
		const state = await stateFor(ctx, conversationId, profileId);
		if (state && state.archivedAt !== archivedAt) {
			await ctx.db.patch("chat_states", state._id, { archivedAt });
		}
	}
}
