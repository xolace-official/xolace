import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

/** How long removed words are held: a report can still show them until then (ADR 0016). */
const HELD_FOR_MS = 30 * 24 * 60 * 60_000;

/** Keeps what a message says now, just before it stops saying it. For staff only. */
export async function holdText(
	ctx: MutationCtx,
	{ _id, authorProfileId, conversationId, editId, parts }: Doc<"chat_items">,
	{ now, reason }: { now: number; reason: Doc<"chat_removed_text">["reason"] }
): Promise<void> {
	// One that Xolace removed has no words left to hold.
	if (!authorProfileId || parts.length === 0) {
		return;
	}
	await ctx.db.insert("chat_removed_text", {
		authorProfileId,
		conversationId,
		editId,
		itemId: _id,
		parts,
		purgeAfter: now + HELD_FOR_MS,
		reason,
		removedAt: now,
	});
}

/** What a message said until an edit took its place, for the safety check alone. */
export const replacedText = (
	ctx: QueryCtx,
	itemId: Id<"chat_items">,
	editId: Id<"chat_edits"> | undefined
): Promise<Doc<"chat_removed_text"> | null> =>
	ctx.db
		.query("chat_removed_text")
		.withIndex("by_item_and_edit", (q) =>
			q.eq("itemId", itemId).eq("editId", editId)
		)
		.first();
