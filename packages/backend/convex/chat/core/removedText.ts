import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

/** How long removed words are held: a report can still show them until then (ADR 0016). */
const HELD_FOR_MS = 30 * 24 * 60 * 60_000;

/** Keeps what a message says now, just before it stops saying it. For staff only. */
export async function holdText(
	ctx: MutationCtx,
	item: Doc<"chat_items">,
	{ now, reason }: { now: number; reason: Doc<"chat_removed_text">["reason"] }
): Promise<void> {
	const { _id, authorProfileId, conversationId, editId, parts, title } = item;
	const staff = staffWriterOf(item);
	// One that Xolace removed has no words left to hold.
	if (!(authorProfileId || staff) || parts.length === 0) {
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
		staff,
		title,
	});
}

/** On an announcement: who wrote what it says now, and when. */
export function staffWriterOf({
	author,
	createdAt,
	editedAt = createdAt,
	editedBy,
}: Doc<"chat_items">): Doc<"chat_removed_text">["staff"] {
	const clerkUserId =
		editedBy ??
		(author.kind === "xolace" ? author.staffClerkUserId : undefined);
	return clerkUserId === undefined ? undefined : { at: editedAt, clerkUserId };
}

/** What a message said until an edit took its place, or Xolace took it down: for the check alone. */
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

/** All that a message said before and is still held, the newest first. */
export async function* heldText(
	ctx: QueryCtx,
	itemId: Id<"chat_items">,
	now: number
): AsyncGenerator<Doc<"chat_removed_text">> {
	for await (const held of ctx.db
		.query("chat_removed_text")
		.withIndex("by_item_and_removedAt", (q) => q.eq("itemId", itemId))
		.order("desc")) {
		// The sweep may not have come for it yet. Any older ones went before it.
		if (held.purgeAfter <= now) {
			return;
		}
		yield held;
	}
}
