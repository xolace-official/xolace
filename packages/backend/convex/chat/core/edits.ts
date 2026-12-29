import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { Reading } from "./conversations";
import { stoppedBy } from "./delivery";
import { holdText } from "./removedText";
import { loadConversation } from "./timeline";

/**
 * An edit of a message others have, from the moment it is written until it is let through. It is
 * kept apart from the message, since the others' live queries read that: one that is held or
 * blocked must not even make them run again. The message takes the new words as it is released.
 */

type Edit = Doc<"chat_edits">;
type Item = Doc<"chat_items">;

/**
 * The most of a member's edits not let through that one page looks up. Each can be as long as a
 * message, and a page of the longest nearly fills what a query may read.
 */
const OPEN_LIMIT = 20;

/** The one edit of this message that is held or blocked, if any. A new one takes its place. */
const openEditOf = (
	ctx: QueryCtx,
	itemId: Id<"chat_items">
): Promise<Edit | null> =>
	ctx.db
		.query("chat_edits")
		.withIndex("by_item_and_open", (q) =>
			q.eq("itemId", itemId).eq("open", true)
		)
		.unique();

/**
 * Gives up the edit of this message that nobody else has seen. Its words go at once, and its row
 * stays for the check, which can still have heard someone in danger. With `editId`, only if that is
 * still the one: another can have taken its place.
 */
export async function dropEditOf(
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	editId?: Id<"chat_edits">
): Promise<void> {
	const edit = await openEditOf(ctx, itemId);
	if (edit && (editId ?? edit._id) === edit._id) {
		await ctx.db.patch("chat_edits", edit._id, {
			open: false,
			parts: [],
			state: "dropped",
		});
	}
}

/** New words for a released message, pending: only its author sees them until `releaseEdit`. */
export async function writeEdit(
	ctx: MutationCtx,
	item: Item,
	{ now, text }: { now: number; text: string }
): Promise<Id<"chat_edits">> {
	await dropEditOf(ctx, item._id);
	return await ctx.db.insert("chat_edits", {
		conversationId: item.conversationId,
		createdAt: now,
		itemId: item._id,
		open: true,
		parts: [{ text, type: "text" }],
		profileId: item.authorProfileId as Id<"emotional_profiles">,
		state: "pending",
	});
}

/**
 * Lets everyone see a pending edit. Of the conversation only `revision` moves, for the saved
 * copies: an edit is no new message, so it doesn't reorder a list, count as unread, bring back an
 * archived chat, or say what anyone read. False when something decided on it first, and once the
 * conversation is locked, rested or ended, which keeps it its author's.
 */
export async function releaseEdit(
	ctx: MutationCtx,
	editId: Id<"chat_edits">,
	now: number
): Promise<boolean> {
	const edit = await ctx.db.get("chat_edits", editId);
	const item = edit && (await ctx.db.get("chat_items", edit.itemId));
	if (edit?.state !== "pending" || !item) {
		return false;
	}
	if (item.hidden) {
		await dropEditOf(ctx, item._id);
		return false;
	}
	const conversation = await loadConversation(ctx, item.conversationId);
	const stopped = stoppedBy(conversation);
	if (stopped) {
		await blockEdit(ctx, editId, stopped);
		return false;
	}
	await holdText(ctx, item, { now, reason: "edited" });
	await ctx.db.patch("chat_items", item._id, {
		editedAt: now,
		editId,
		fallbackText: undefined,
		parts: edit.parts,
	});
	// The message has the words now, and a copy here would outlive them there.
	await ctx.db.patch("chat_edits", editId, {
		open: false,
		parts: [],
		state: "released",
	});
	await ctx.db.patch("chat_conversations", conversation._id, {
		revision: conversation.revision + 1,
	});
	return true;
}

/** Keeps a pending edit from everyone but its author. The message says what it said. */
export async function blockEdit(
	ctx: MutationCtx,
	editId: Id<"chat_edits">,
	blockReason: NonNullable<Edit["blockReason"]>
): Promise<boolean> {
	const edit = await ctx.db.get("chat_edits", editId);
	if (edit?.state !== "pending") {
		return false;
	}
	await ctx.db.patch("chat_edits", editId, { blockReason, state: "blocked" });
	return true;
}

/** This member's own edits not let through in this conversation, the newest, by their message. */
export async function openEditsBy(
	ctx: QueryCtx,
	{ conversation, member }: Reading
): Promise<ReadonlyMap<Id<"chat_items">, Edit>> {
	const edits = await ctx.db
		.query("chat_edits")
		.withIndex("by_conversation_profile_and_open", (q) =>
			q
				.eq("conversationId", conversation._id)
				.eq("profileId", member.profileId)
				.eq("open", true)
		)
		.order("desc")
		.take(OPEN_LIMIT);
	return new Map(edits.map((edit) => [edit.itemId, edit]));
}

/** The edits waiting since `before` or longer, the oldest first. */
export const editsPendingSince = (
	ctx: QueryCtx,
	before: number,
	limit: number
): Promise<Edit[]> =>
	ctx.db
		.query("chat_edits")
		.withIndex("by_state_and_createdAt", (q) =>
			q.eq("state", "pending").lte("createdAt", before)
		)
		.take(limit);
