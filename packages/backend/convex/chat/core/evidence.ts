import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";

type Item = Doc<"chat_items">;

/** What a report may show of a conversation: only what everyone in it could see (ADR 0016). */

const sharedIn = (
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	{ after = 0, before = Number.POSITIVE_INFINITY } = {}
) =>
	ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_state_and_seq", (q) =>
			q
				.eq("conversationId", conversationId)
				.eq("audience", undefined)
				.eq("state", "released")
				.gt("seq", after)
				.lt("seq", before)
		);

/** Up to `count` messages. The timeline's own lines aren't any. */
async function messagesFrom(
	items: AsyncIterable<Item>,
	count: number
): Promise<Item[]> {
	const messages: Item[] = [];
	if (count === 0) {
		return messages;
	}
	for await (const item of items) {
		if (item.type === "message") {
			messages.push(item);
		}
		if (messages.length === count) {
			break;
		}
	}
	return messages;
}

/** A message with up to `before` others ahead of it and `after` behind it, in their order. */
export async function messagesAround(
	ctx: QueryCtx,
	item: Item,
	{ after, before }: { after: number; before: number }
): Promise<Item[]> {
	const { conversationId, seq } = item;
	const older = sharedIn(ctx, conversationId, { before: seq }).order("desc");
	const newer = sharedIn(ctx, conversationId, { after: seq }).order("asc");
	return [
		...(await messagesFrom(older, before)).reverse(),
		item,
		...(await messagesFrom(newer, after)),
	];
}

/** The newest message that everyone has, one deleted since too. */
export async function latestMessage(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<Item | null> {
	const newest = sharedIn(ctx, conversationId).order("desc");
	return (await messagesFrom(newest, 1))[0] ?? null;
}

/**
 * Someone else's message (only those have an author) that this member has been shown. Null for all else alike: their own, one
 * held or blocked, which they aren't told of, and what no person wrote.
 */
export async function othersMessage(
	ctx: QueryCtx,
	{ conversation, member }: Membership,
	itemId: Id<"chat_items">
): Promise<(Item & { authorProfileId: Id<"emotional_profiles"> }) | null> {
	const item = await ctx.db.get("chat_items", itemId);
	const authorProfileId = item?.authorProfileId;
	return authorProfileId &&
		authorProfileId !== member.profileId &&
		item.conversationId === conversation._id &&
		item.state === "released" &&
		item.seq >= member.joinedAtSeq
		? { ...item, authorProfileId }
		: null;
}
