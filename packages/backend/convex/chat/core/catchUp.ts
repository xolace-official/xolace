import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { NewMember } from "./conversations";
import { flippedAt } from "./cutover";
import { stateFor } from "./unread";

/**
 * Brings a conversation up to what an old build has done since it was made, which the core isn't
 * told of: when they last talked, who archived it, and the names they go by. What they did in the
 * new chat stands: the time only goes forward, and once the switch has been on, the rest is as
 * they left it there.
 */
export async function catchUp(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">,
	{
		lastItemAt,
		members,
	}: {
		lastItemAt: number;
		/** None: the switch is on, though its time isn't written yet. */
		members: Pick<NewMember, "archivedAt" | "nameShown" | "profileId">[];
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
	for (const { archivedAt, nameShown, profileId } of members) {
		const member = await ctx.db
			.query("chat_members")
			.withIndex("by_conversation_and_profile", (q) =>
				q.eq("conversationId", conversationId).eq("profileId", profileId)
			)
			.unique();
		if (member && member.nameShown !== nameShown) {
			await ctx.db.patch("chat_members", member._id, { nameShown });
		}
		const state = await stateFor(ctx, conversationId, profileId);
		if (state && state.archivedAt !== archivedAt) {
			await ctx.db.patch("chat_states", state._id, { archivedAt });
		}
	}
}
