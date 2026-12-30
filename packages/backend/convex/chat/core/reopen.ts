import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { placeInLists } from "./conversations";
import { loadConversation } from "./timeline";
import { startCounting, stateFor } from "./unread";

/**
 * Opens a conversation again for these members, whatever they had done with it: back in the list
 * of one who archived it, and counted as unread again. Whether they muted it is theirs to change.
 * A lock stays. The event that says so is the caller's.
 */
export async function reopenConversation(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">,
	members: Pick<Doc<"chat_members">, "nameShown" | "profileId">[]
): Promise<void> {
	const { _id } = await loadConversation(ctx, conversationId);
	await ctx.db.patch("chat_conversations", _id, {
		closedAt: undefined,
		status: "open",
	});
	for (const { nameShown, profileId } of members) {
		const member = await ctx.db
			.query("chat_members")
			.withIndex("by_conversation_and_profile", (q) =>
				q.eq("conversationId", _id).eq("profileId", profileId)
			)
			.unique();
		if (member) {
			await ctx.db.patch("chat_members", member._id, {
				access: "read_write",
				nameShown,
				state: "active",
			});
		}
		const state = await stateFor(ctx, _id, profileId);
		if (state?.archivedAt !== undefined) {
			await ctx.db.patch("chat_states", state._id, { archivedAt: undefined });
		}
	}
	await placeInLists(ctx, _id);
	await startCounting(ctx, _id);
}
