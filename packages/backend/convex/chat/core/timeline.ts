import type { PaginationOptions } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";
import { privateCardsBeside } from "./privateCards";

type Item = Doc<"chat_items">;
type ConversationId = Id<"chat_conversations">;

const SCHEMA_VERSION = 1;

export async function loadConversation(
	ctx: QueryCtx,
	conversationId: ConversationId
) {
	const conversation = await ctx.db.get("chat_conversations", conversationId);
	if (!conversation) {
		throw new Error("The conversation is gone");
	}
	return conversation;
}

/** A timeline event: seen by everyone at once, and never unread. */
export async function addEvent(
	ctx: MutationCtx,
	args: {
		conversationId: ConversationId;
		event: NonNullable<Item["event"]>;
		fallbackText: string;
		now: number;
	}
): Promise<void> {
	const conversation = await loadConversation(ctx, args.conversationId);
	const seq = conversation.lastSeq + 1;
	await ctx.db.insert("chat_items", {
		author: { kind: "xolace" },
		conversationId: args.conversationId,
		createdAt: args.now,
		event: args.event,
		fallbackText: args.fallbackText,
		ordinal: conversation.lastOrdinal,
		parts: [],
		releasedAt: args.now,
		schemaVersion: SCHEMA_VERSION,
		seq,
		state: "released",
		type: "event",
	});
	await ctx.db.patch("chat_conversations", args.conversationId, {
		lastItemAt: args.now,
		lastSeq: seq,
		revision: conversation.revision + 1,
	});
}

/**
 * Puts a card right after `beside` in one member's timeline, for their eyes only. Nothing
 * the others are told may give it away, so it takes no `seq` of its own (a gap would show)
 * and moves nothing on the conversation or on anyone's read position. Their own list
 * doesn't reorder for it either, and `revision` doesn't tell their offline copy.
 */
export async function givePrivateCard(
	ctx: MutationCtx,
	args: {
		beside: Item;
		card: NonNullable<Item["card"]>;
		fallbackText: string;
		now: number;
		to: Id<"emotional_profiles">;
	}
): Promise<void> {
	await ctx.db.insert("chat_items", {
		audience: args.to,
		author: { kind: "xolace" },
		card: args.card,
		conversationId: args.beside.conversationId,
		createdAt: args.now,
		fallbackText: args.fallbackText,
		parts: [],
		releasedAt: args.now,
		schemaVersion: SCHEMA_VERSION,
		seq: args.beside.seq,
		state: "released",
		type: "card",
	});
}

/** The message this person already sent under this key, if any. */
export const messageSentAs = (
	ctx: QueryCtx,
	key: {
		authorProfileId: Id<"emotional_profiles">;
		clientId: string;
		conversationId: ConversationId;
	}
): Promise<Item | null> =>
	ctx.db
		.query("chat_items")
		.withIndex("by_conversation_author_and_clientId", (q) =>
			q
				.eq("conversationId", key.conversationId)
				.eq("authorProfileId", key.authorProfileId)
				.eq("clientId", key.clientId)
		)
		.first();

/** What a message says, as it was sent. */
export const textOf = (item: Item) =>
	item.parts.map((part) => part.text).join("\n");

/** A member's message, pending: only they see it until `releaseMessage` (`delivery.ts`). */
export async function writeMessage(
	ctx: MutationCtx,
	args: {
		authorProfileId: Id<"emotional_profiles">;
		clientId: string;
		conversationId: ConversationId;
		now: number;
		quoteOf?: Id<"chat_items">;
		text: string;
	}
): Promise<Item> {
	const { lastSeq } = await loadConversation(ctx, args.conversationId);
	const seq = lastSeq + 1;
	await ctx.db.patch("chat_conversations", args.conversationId, {
		lastSeq: seq,
	});
	const itemId = await ctx.db.insert("chat_items", {
		author: { kind: "member", profileId: args.authorProfileId },
		authorProfileId: args.authorProfileId,
		clientId: args.clientId,
		conversationId: args.conversationId,
		createdAt: args.now,
		fallbackText: args.text,
		parts: [{ text: args.text, type: "text" }],
		quoteOf: args.quoteOf,
		schemaVersion: SCHEMA_VERSION,
		seq,
		state: "pending",
		type: "message",
	});
	const item = await ctx.db.get("chat_items", itemId);
	if (!item) {
		throw new Error("The message just written is gone");
	}
	return item;
}

/**
 * What this member may see of the items everyone shares. An item not let through is its
 * author's only, until they send another in place of a blocked one. A private card isn't
 * one of them, not even for the member it is for: only `pageFor` adds it.
 */
function visibleTo(item: Item, member: Membership["member"]): boolean {
	const theirs =
		item.authorProfileId === member.profileId && item.deletedAt === undefined;
	return item.audience === undefined && (item.state === "released" || theirs);
}

/**
 * Whether this item is in the member's conversation, and theirs to see. Never a private
 * card: a quote of one would tell the others that it is there.
 */
export async function canQuote(
	ctx: QueryCtx,
	{ conversation, member }: Membership,
	itemId: Id<"chat_items">
): Promise<boolean> {
	const item = await ctx.db.get("chat_items", itemId);
	return (
		item?.conversationId === conversation._id &&
		item.seq >= member.joinedAtSeq &&
		visibleTo(item, member)
	);
}

const timelineOf = (ctx: QueryCtx, { conversation, member }: Membership) =>
	ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_and_seq", (q) =>
			q
				.eq("conversationId", conversation._id)
				.eq("audience", undefined)
				.gte("seq", member.joinedAtSeq)
		)
		.order("desc");

/**
 * The newest item this member may see. Reads the three states apart, so another's
 * blocked messages, however many, are never read on the way.
 */
export async function lastItemFor(
	ctx: QueryCtx,
	{ conversation, member }: Membership
): Promise<Item | null> {
	const released = ctx.db
		.query("chat_items")
		.withIndex("by_conversation_state_and_seq", (q) =>
			q
				.eq("conversationId", conversation._id)
				.eq("state", "released")
				.gte("seq", member.joinedAtSeq)
		)
		.order("desc");
	const own = (["pending", "blocked"] as const).map((state) =>
		ctx.db
			.query("chat_items")
			.withIndex("by_conversation_author_state_and_seq", (q) =>
				q
					.eq("conversationId", conversation._id)
					.eq("authorProfileId", member.profileId)
					.eq("state", state)
			)
			.order("desc")
	);
	let newest: Item | null = null;
	for (const items of [released, ...own]) {
		for await (const item of items) {
			if (visibleTo(item, member)) {
				newest = newest && newest.seq > item.seq ? newest : item;
				break;
			}
		}
	}
	return newest;
}

/**
 * A page of the timeline, newest first: what this member may see of it, each of their
 * private cards after the item it stands beside. The cards are read apart from the shared
 * items, so nobody else's page is shorter, or even asked for again, because of one.
 */
export async function pageFor(
	ctx: QueryCtx,
	membership: Membership,
	paginationOpts: PaginationOptions
) {
	const result = await timelineOf(ctx, membership).paginate(paginationOpts);
	const cards = await privateCardsBeside(ctx, membership, result.page);
	return {
		...result,
		page: result.page.flatMap((item) => [
			...cards.filter(({ seq }) => seq === item.seq),
			...(visibleTo(item, membership.member) ? [item] : []),
		]),
	};
}
