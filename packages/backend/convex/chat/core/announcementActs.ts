import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { currentOf, newestIn } from "./announcements";
import { dropTotals } from "./reactionTotals";
import { holdText } from "./removedText";
import { loadConversation } from "./timeline";

/** What staff do to an announcement that is out: change its words, or take it away. */

type Item = Doc<"chat_items">;

/** How many earlier versions of one are kept, beside how long (`removedText.ts`). */
const VERSIONS_MAX = 50;

/**
 * Which words an announcement has. An edit says which ones it was written over, so it can't undo
 * another that came in between.
 */
export const versionOf = ({ createdAt, editedAt }: Item): number =>
	editedAt ?? createdAt;

/** What an announcement said before each edit, the newest first. */
export const earlierVersionsOf = (
	ctx: QueryCtx,
	itemId: Id<"chat_items">
): Promise<Doc<"chat_removed_text">[]> =>
	ctx.db
		.query("chat_removed_text")
		.withIndex("by_item_and_edit", (q) =>
			q.eq("itemId", itemId).eq("editId", undefined)
		)
		.order("desc")
		.take(VERSIONS_MAX + 1);

/**
 * Gives an announcement other words. It stays where it is, as unread as it was for each: only
 * `revision` moves, for the copies that phones keep.
 */
export async function editAnnouncement(
	ctx: MutationCtx,
	item: Item,
	{
		now,
		staffClerkUserId,
		...said
	}: Pick<Item, "parts" | "title"> & { now: number; staffClerkUserId: string }
): Promise<void> {
	await holdText(ctx, item, { now, reason: "edited" });
	const [oldest] = (await earlierVersionsOf(ctx, item._id)).slice(VERSIONS_MAX);
	if (oldest) {
		await ctx.db.delete("chat_removed_text", oldest._id);
	}
	await ctx.db.patch("chat_items", item._id, {
		// Two in the same millisecond are still two versions.
		editedAt: Math.max(now, versionOf(item) + 1),
		editedBy: staffClerkUserId,
		parts: said.parts,
		title: said.title,
	});
	await tellCopies(ctx, item.conversationId, {});
}

/**
 * Takes an announcement away from everyone, and leaves nothing in its place. No longer `released`,
 * it is in nothing that anyone reads. The row stays, without its words: someone who had it open can
 * still say that they read up to it.
 */
export async function deleteAnnouncement(
	ctx: MutationCtx,
	item: Item,
	now: number
): Promise<void> {
	await holdText(ctx, item, { now, reason: "deleted" });
	await ctx.db.patch("chat_items", item._id, {
		deletedAt: now,
		parts: [],
		state: "blocked",
		title: undefined,
	});
	await dropTotals(ctx, item._id);
	const newest = await newestIn(ctx, item.conversationId);
	const current = await currentOf(ctx);
	await tellCopies(ctx, item.conversationId, {
		deleted: [...(current?.deleted ?? []), item.ordinal ?? 0],
		lastItemId: newest?._id,
		lastOrdinal: newest?.ordinal ?? 0,
	});
}

/**
 * Moves what Connect and the badge go by. For one further back too, though Connect doesn't show it:
 * its row is how a phone hears that the copy it keeps is old.
 */
async function tellCopies(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">,
	moved: Partial<
		Pick<Doc<"chat_announcements">, "deleted" | "lastItemId" | "lastOrdinal">
	>
): Promise<void> {
	const current = await currentOf(ctx);
	if (!current) {
		throw new Error("Nothing was announced");
	}
	const { revision: last } = await loadConversation(ctx, conversationId);
	const revision = last + 1;
	await ctx.db.patch("chat_conversations", conversationId, { revision });
	await ctx.db.patch("chat_announcements", current._id, { ...moved, revision });
}
