import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";
import { visibleTo } from "./timeline";

type Item = Doc<"chat_items">;

/** The item, if it is in the member's conversation and theirs to see. Never a private card. */
export async function itemFor(
	ctx: QueryCtx,
	{ conversation, member }: Membership,
	itemId: Id<"chat_items">
): Promise<Item | null> {
	const item = await ctx.db.get("chat_items", itemId);
	return item?.conversationId === conversation._id &&
		item.seq >= member.joinedAtSeq &&
		visibleTo(item, member)
		? item
		: null;
}

/**
 * The message this one quotes, as it is now and for this reader, who need not be its author.
 * Null for one they can't be shown: held, blocked, taken back, removed, or from before they
 * joined. All the same null, since which of them it is isn't theirs to know.
 */
export async function quotedIn(
	ctx: QueryCtx,
	membership: Membership,
	{ quoteOf }: Item
): Promise<Item | null | undefined> {
	if (!quoteOf) {
		return;
	}
	const original = await itemFor(ctx, membership, quoteOf);
	return original?.type === "message" &&
		original.deletedAt === undefined &&
		!original.hidden
		? original
		: null;
}
