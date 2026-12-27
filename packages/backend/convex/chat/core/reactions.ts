import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";
import { originalFor } from "./quotes";
import { loadConversation } from "./timeline";

type Item = Doc<"chat_items">;

/** More than a conversation has members, who have one each. */
const MOST = 100;

/**
 * The message, if this member may react to it: one everyone here has. Null for every other alike,
 * their own held one too.
 */
export async function reactableFor(
	ctx: QueryCtx,
	membership: Membership,
	itemId: Id<"chat_items">
): Promise<Item | null> {
	const item = await originalFor(ctx, membership, itemId);
	return item?.state === "released" ? item : null;
}

/** The reactions on a message, the first person's to react first. None on one that has gone. */
export async function reactionsOn(
	ctx: QueryCtx,
	{ _id, deletedAt, hidden, state, type }: Item
): Promise<Doc<"chat_reactions">[]> {
	if (type !== "message" || state !== "released" || deletedAt || hidden) {
		return [];
	}
	const reactions = await ctx.db
		.query("chat_reactions")
		.withIndex("by_item_and_profile", (q) => q.eq("itemId", _id))
		.take(MOST);
	return reactions.sort((a, b) => a._creationTime - b._creationTime);
}

/** Takes every reaction off a message that is deleted. */
export async function clearReactions(
	ctx: MutationCtx,
	itemId: Id<"chat_items">
): Promise<void> {
	for await (const { _id } of ctx.db
		.query("chat_reactions")
		.withIndex("by_item_and_profile", (q) => q.eq("itemId", itemId))) {
		await ctx.db.delete("chat_reactions", _id);
	}
}

/**
 * Puts this member's one reaction on a message, in place of the last, or takes it off with null.
 * Of the conversation only `revision` moves, for the saved copies: a reaction is no message, so
 * it doesn't reorder a list, count as unread, or say what anyone read.
 */
export async function reactAs(
	ctx: MutationCtx,
	{ member }: Membership,
	item: Item,
	{ emoji, now }: { emoji: string | null; now: number }
): Promise<void> {
	const { conversationId } = item;
	const { profileId } = member;
	const last = await ctx.db
		.query("chat_reactions")
		.withIndex("by_item_and_profile", (q) =>
			q.eq("itemId", item._id).eq("profileId", profileId)
		)
		.unique();
	if ((last?.emoji ?? null) === emoji) {
		return;
	}
	if (emoji === null) {
		if (last) {
			await ctx.db.delete("chat_reactions", last._id);
		}
	} else if (last) {
		await ctx.db.patch("chat_reactions", last._id, { at: now, emoji });
	} else {
		await ctx.db.insert("chat_reactions", {
			at: now,
			conversationId,
			emoji,
			itemId: item._id,
			profileId,
		});
	}
	const { revision } = await loadConversation(ctx, conversationId);
	await ctx.db.patch("chat_conversations", conversationId, {
		revision: revision + 1,
	});
}
