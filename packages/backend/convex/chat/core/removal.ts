import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { Membership } from "./conversations";
import { dropEditOf } from "./edits";
import { clearReactions } from "./reactions";
import { holdText } from "./removedText";
import { loadConversation } from "./timeline";
import { recountUnread } from "./unread";

type Item = Doc<"chat_items">;

/** This member's own message, one already deleted too. Null for any other item. */
export async function ownMessage(
	ctx: MutationCtx,
	{ conversation, member }: Membership,
	itemId: Id<"chat_items">
): Promise<Item | null> {
	const item = await ctx.db.get("chat_items", itemId);
	return item?.conversationId === conversation._id &&
		item.type === "message" &&
		item.authorProfileId === member.profileId
		? item
		: null;
}

/** Its words go to those held, and all that follows from it for everyone else goes with them. */
async function takeAway(
	ctx: MutationCtx,
	item: Item,
	{
		now,
		reason,
		tombstone,
	}: {
		now: number;
		reason: "deleted" | "hidden";
		tombstone: Partial<Item>;
	}
): Promise<void> {
	await holdText(ctx, item, { now, reason });
	await dropEditOf(ctx, item._id);
	await ctx.db.patch("chat_items", item._id, {
		...tombstone,
		fallbackText: undefined,
		parts: [],
	});
	if (item.state !== "released") {
		return;
	}
	await clearReactions(ctx, item._id);
	await recountUnread(ctx, item._id);
	const { _id, revision } = await loadConversation(ctx, item.conversationId);
	await ctx.db.patch("chat_conversations", _id, { revision: revision + 1 });
}

/**
 * Takes a message away for everyone, for good. One they all had leaves a tombstone. One that only
 * its author had, held or blocked, just goes, and nothing the others read moves: they were never
 * told of it. It stops being `pending`, or the check would still let it out.
 */
export async function deleteMessage(
	ctx: MutationCtx,
	item: Item,
	now: number
): Promise<void> {
	if (item.deletedAt !== undefined) {
		return;
	}
	await takeAway(ctx, item, {
		now,
		reason: "deleted",
		tombstone: {
			deletedAt: now,
			...(item.state === "pending" && { state: "blocked" }),
		},
	});
}

/**
 * Xolace takes down a message that everyone has, its author's own copy too. One that is already
 * gone stays as it is, and it says so with false.
 */
export async function hideMessage(
	ctx: MutationCtx,
	item: Item,
	{ now, reportId }: { now: number; reportId?: Id<"moderation_reports"> }
): Promise<boolean> {
	if (item.state !== "released" || item.deletedAt || item.hidden) {
		return false;
	}
	await takeAway(ctx, item, {
		now,
		reason: "hidden",
		tombstone: { hidden: { at: now, reportId } },
	});
	return true;
}
