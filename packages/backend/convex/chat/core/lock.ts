import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { loadConversation } from "./timeline";

/**
 * Staff stop messages in one conversation, for everyone in it. Beside its status, so it stays
 * through a rest and a reopening, and only `unlock` takes it off. What was still being checked is
 * refused as it is decided on (`stoppedBy`, `delivery.ts`). `revision` moves, for the copies that
 * phones keep.
 */

type ConversationId = Id<"chat_conversations">;

/** Not one that is gone, with the account of someone in it. */
export const isLocked = async (
	ctx: QueryCtx,
	id: ConversationId
): Promise<boolean> =>
	(await ctx.db.get("chat_conversations", id))?.lock !== undefined;

/** False when it was locked already, which keeps since when and for which report. */
export async function lock(
	ctx: MutationCtx,
	id: ConversationId,
	by: NonNullable<Doc<"chat_conversations">["lock"]>
): Promise<boolean> {
	const { lock: already, revision } = await loadConversation(ctx, id);
	if (already) {
		return false;
	}
	await ctx.db.patch("chat_conversations", id, {
		lock: by,
		revision: revision + 1,
	});
	return true;
}

/** False when it wasn't locked. */
export async function unlock(
	ctx: MutationCtx,
	id: ConversationId
): Promise<boolean> {
	const { lock: current, revision } = await loadConversation(ctx, id);
	if (!current) {
		return false;
	}
	await ctx.db.patch("chat_conversations", id, {
		lock: undefined,
		revision: revision + 1,
	});
	return true;
}
