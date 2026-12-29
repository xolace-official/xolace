import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { blockMessage, pendingSince, releaseMessage } from "./delivery";
import { blockEdit, editsPendingSince, releaseEdit } from "./edits";
import { replacedText } from "./removedText";
import { textOf } from "./timeline";

/** Which words the check before delivery is of: a message as it was sent, or an edit of it. */
export interface CheckedKey {
	editId?: Id<"chat_edits">;
	itemId: Id<"chat_items">;
}

/** Those words, and where they stand. A message and an edit of it are each decided on once. */
export interface Checked {
	/** When they were written. */
	createdAt: number;
	item: Doc<"chat_items">;
	key: CheckedKey;
	state: Doc<"chat_edits">["state"];
	/**
	 * Null once their author has taken them away. Not once an edit has replaced them, or Xolace has:
	 * the others read them, so a crisis in them is still looked for.
	 */
	text: string | null;
}

/** Null once the message is gone. */
export async function checkedBy(
	ctx: QueryCtx,
	{ editId, itemId }: CheckedKey
): Promise<Checked | null> {
	const item = await ctx.db.get("chat_items", itemId);
	const edit = editId && (await ctx.db.get("chat_edits", editId));
	if (!item || edit === null) {
		return null;
	}
	const waits = edit?.state === "pending" || edit?.state === "blocked";
	const said =
		item.editId === editId && !item.hidden
			? item
			: await replacedText(ctx, itemId, editId);
	const has = waits ? edit : said;
	return {
		createdAt: (edit ?? item).createdAt,
		item,
		key: { editId, itemId },
		state: (edit ?? item).state,
		text:
			has?.parts.length && item.deletedAt === undefined ? textOf(has) : null,
	};
}

/** Lets everyone see them. False when something decided on them first. */
export const releaseChecked = (
	ctx: MutationCtx,
	{ key: { editId, itemId } }: Checked,
	now: number
): Promise<boolean> =>
	editId ? releaseEdit(ctx, editId, now) : releaseMessage(ctx, itemId, now);

/** Keeps them from everyone but their author. False when something decided on them first. */
export const blockChecked = (
	ctx: MutationCtx,
	{ key: { editId, itemId } }: Checked,
	reason: NonNullable<Doc<"chat_items">["blockReason"]>
): Promise<boolean> =>
	editId ? blockEdit(ctx, editId, reason) : blockMessage(ctx, itemId, reason);

/** Those waiting since `before` or longer: up to `limit` messages, and as many edits. */
export async function waitingSince(
	ctx: QueryCtx,
	before: number,
	limit: number
): Promise<CheckedKey[]> {
	const items = await pendingSince(ctx, before, limit);
	const edits = await editsPendingSince(ctx, before, limit);
	return [
		...items.map(({ _id }) => ({ itemId: _id })),
		...edits.map(({ _id, itemId }) => ({ editId: _id, itemId })),
	];
}
