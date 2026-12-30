import type { PaginationResult } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

/** How long removed words are held: a report can still show them until then (ADR 0016). */
export const HELD_FOR_MS = 30 * 24 * 60 * 60_000;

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

/** Whether anything they wrote is held still. */
export const isHoldingTextOf = async (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> =>
	(await ctx.db
		.query("chat_removed_text")
		.withIndex("by_author", (q) => q.eq("authorProfileId", profileId))
		.first()) !== null;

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
		// The sweep may not have come for it yet. Any older ones go with it (`dropText`).
		if (held.purgeAfter <= now) {
			return;
		}
		yield held;
	}
}

/** What may be purged by then, the first due first. */
export async function textDueBy(
	ctx: QueryCtx,
	by: number,
	page: { cursor: string | null; numItems: number }
): Promise<PaginationResult<Id<"chat_removed_text">>> {
	const due = await ctx.db
		.query("chat_removed_text")
		.withIndex("by_purgeAfter", (q) => q.lte("purgeAfter", by))
		.paginate(page);
	return { ...due, page: due.page.map(({ _id }) => _id) };
}

export const removedTextById = (
	ctx: QueryCtx,
	id: Id<"chat_removed_text">
): Promise<Doc<"chat_removed_text"> | null> =>
	ctx.db.get("chat_removed_text", id);

/** Holds words for longer. Never for less time than they had. */
export async function holdTextUntil(
	ctx: MutationCtx,
	{ _id, purgeAfter }: Doc<"chat_removed_text">,
	until: number
): Promise<void> {
	if (until > purgeAfter) {
		await ctx.db.patch("chat_removed_text", _id, { purgeAfter: until });
	}
}

/** More versions than are held of one message by then, at up to 100,000 bytes each. */
const MOST_OLDER = 50;

/**
 * Deletes words that were held, and what the message said before them: the newest of what is held
 * passes for the last it said (`heldText`).
 */
export async function dropText(
	ctx: MutationCtx,
	{ _id, itemId, removedAt }: Doc<"chat_removed_text">
): Promise<void> {
	const older = await ctx.db
		.query("chat_removed_text")
		.withIndex("by_item_and_removedAt", (q) =>
			q.eq("itemId", itemId).lt("removedAt", removedAt)
		)
		.take(MOST_OLDER);
	for (const held of older) {
		await ctx.db.delete("chat_removed_text", held._id);
	}
	await ctx.db.delete("chat_removed_text", _id);
}
