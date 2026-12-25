import type { PaginationOptions } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";
import { privateCardsIn, type Stretch } from "./privateCards";

type Item = Doc<"chat_items">;
type ConversationId = Id<"chat_conversations">;

const SCHEMA_VERSION = 1;
/** A member's held or blocked messages in one page: more than they send between two others. */
const OWN_LIMIT = 200;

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

/**
 * The next place in the timeline. A message takes one as it is written, but moves `lastSeq`
 * only once it is let through: every live query reads the conversation, so a change to it
 * would tell the others' phones that one was sent and held.
 */
async function nextSeq(
	ctx: QueryCtx,
	{ _id, lastSeq }: Doc<"chat_conversations">
): Promise<number> {
	const newest = await ctx.db
		.query("chat_items")
		.withIndex("by_conversation_and_seq", (q) => q.eq("conversationId", _id))
		.order("desc")
		.first();
	return Math.max(lastSeq, newest?.seq ?? 0) + 1;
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
	const seq = await nextSeq(ctx, conversation);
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
	const conversation = await loadConversation(ctx, args.conversationId);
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
		seq: await nextSeq(ctx, conversation),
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

/** What everyone here sees: never read through what only one of them does. */
const sharedItems = (
	ctx: QueryCtx,
	{ conversation, member }: Membership,
	after = member.joinedAtSeq - 1
) =>
	ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_state_and_seq", (q) =>
			q
				.eq("conversationId", conversation._id)
				.eq("audience", undefined)
				.eq("state", "released")
				.gt("seq", after)
		);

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

/** This member's own messages in this stretch that were never let through. */
async function ownUnreleasedIn(
	ctx: QueryCtx,
	{ conversation, member }: Membership,
	{ before, from }: Stretch
): Promise<Item[]> {
	const own = await Promise.all(
		(["pending", "blocked"] as const).map((state) =>
			ctx.db
				.query("chat_items")
				.withIndex("by_conversation_author_state_and_seq", (q) =>
					q
						.eq("conversationId", conversation._id)
						.eq("authorProfileId", member.profileId)
						.eq("state", state)
						.gte("seq", from)
						.lt("seq", before)
				)
				.order("desc")
				.take(OWN_LIMIT)
		)
	);
	return own.flat().filter((item) => visibleTo(item, member));
}

/**
 * A page of the timeline, newest first: what everyone sees, and between them what only this
 * member does, their private cards and their own messages not let through. Those are read
 * apart, so nobody else's page is shorter, or even asked for again, because of one.
 */
export async function pageFor(
	ctx: QueryCtx,
	membership: Membership,
	paginationOpts: PaginationOptions
) {
	const result = await sharedItems(ctx, membership)
		.order("desc")
		.paginate(paginationOpts);
	const stretch = await stretchOf(ctx, membership, {
		isDone: result.isDone,
		isFirst: paginationOpts.cursor === null,
		page: result.page,
	});
	const [cards, own] = await Promise.all([
		privateCardsIn(ctx, membership, stretch),
		ownUnreleasedIn(ctx, membership, stretch),
	]);
	return {
		...result,
		// A card has the `seq` of the message it stands beside, and stays ahead of it.
		page: [...cards, ...own, ...result.page].sort((a, b) => b.seq - a.seq),
	};
}

/** What a page covers: down from the page before it, so each private item is in just one. */
async function stretchOf(
	ctx: QueryCtx,
	membership: Membership,
	{ isDone, isFirst, page }: { isDone: boolean; isFirst: boolean; page: Item[] }
): Promise<Stretch> {
	const newer = isFirst
		? null
		: await sharedItems(ctx, membership, page[0]?.seq).order("asc").first();
	const { joinedAtSeq } = membership.member;
	return {
		before: newer?.seq ?? Number.POSITIVE_INFINITY,
		from: isDone ? joinedAtSeq : (page.at(-1)?.seq ?? joinedAtSeq),
	};
}
