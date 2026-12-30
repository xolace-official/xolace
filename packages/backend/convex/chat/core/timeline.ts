import type { PaginationOptions } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { placeInLists, type Reading } from "./conversations";
import { privateCardsIn, type Stretch } from "./privateCards";

type Item = Doc<"chat_items">;
type ConversationId = Id<"chat_conversations">;

export const SCHEMA_VERSION = 1;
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
export async function nextSeq(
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

/**
 * A timeline event: seen by everyone at once, and never unread. `ahead`: a card right before it,
 * for one member's eyes only. The card takes a `seq`, since it may be the first thing there is,
 * and nobody is told one.
 */
export async function addEvent(
	ctx: MutationCtx,
	args: {
		ahead?: {
			card: NonNullable<Item["card"]>;
			fallbackText: string;
			to: Id<"emotional_profiles">;
		};
		conversationId: ConversationId;
		event: NonNullable<Item["event"]>;
		fallbackText: string;
		now: number;
	}
): Promise<Id<"chat_items">> {
	const conversation = await loadConversation(ctx, args.conversationId);
	let seq = await nextSeq(ctx, conversation);
	if (args.ahead) {
		await givePrivateCard(ctx, {
			...args.ahead,
			beside: {
				conversationId: args.conversationId,
				createdAt: args.now,
				seq,
			},
			now: args.now,
		});
		seq += 1;
	}
	const itemId = await ctx.db.insert("chat_items", {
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
	await placeInLists(ctx, args.conversationId);
	return itemId;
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
		beside: Pick<Item, "conversationId" | "createdAt" | "seq">;
		card: NonNullable<Item["card"]>;
		fallbackText: string;
		now: number;
		to: Id<"emotional_profiles">;
	}
): Promise<void> {
	await ctx.db.insert("chat_items", {
		audience: args.to,
		author: { kind: "xolace" },
		besideAt: args.beside.createdAt,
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

/** When the last message that everyone has was let through. */
export async function lastMessageReleasedAt(
	ctx: QueryCtx,
	{ _id, lastOrdinal }: Doc<"chat_conversations">
): Promise<number | undefined> {
	// The events after it share its ordinal, and were written later.
	const item = await ctx.db
		.query("chat_items")
		.withIndex("by_conversation_and_ordinal", (q) =>
			q.eq("conversationId", _id).eq("ordinal", lastOrdinal)
		)
		.first();
	return item?.type === "message" ? item.releasedAt : undefined;
}

/** What a message says. */
export const textOf = ({ parts }: Pick<Item, "parts">) =>
	parts.map((part) => part.text).join("\n");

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
 * one of them, not even for the member it is for: only a page adds it.
 */
export function visibleTo(item: Item, member: Reading["member"]): boolean {
	const theirs =
		item.authorProfileId === member.profileId && item.deletedAt === undefined;
	return item.audience === undefined && (item.state === "released" || theirs);
}

/** What everyone here sees: never read through what only one of them does. */
const sharedItems = (
	ctx: QueryCtx,
	{ conversation, member }: Reading,
	after = member.joinedAtSeq - 1,
	upTo?: number
) =>
	ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_state_and_seq", (q) => {
			const from = q
				.eq("conversationId", conversation._id)
				.eq("audience", undefined)
				.eq("state", "released")
				.gt("seq", after);
			return upTo === undefined ? from : from.lte("seq", upTo);
		});

/**
 * The newest item this member may see. Reads what is shared and their own apart, so another's
 * blocked messages and private cards, however many, are never read on the way: nor is this
 * asked again because of one.
 */
export async function lastItemFor(
	ctx: QueryCtx,
	membership: Reading
): Promise<Item | null> {
	const { conversation, member } = membership;
	const released = sharedItems(ctx, membership).order("desc");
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
 * The newest message this member may see, for a chat whose newest item is an event. Few events
 * stand between: resting, picking back up and asking again.
 */
export async function lastMessageFor(
	ctx: QueryCtx,
	membership: Reading
): Promise<Item | null> {
	const { conversation, member } = membership;
	const released = sharedItems(ctx, membership).order("desc");
	const blocked = ctx.db
		.query("chat_items")
		.withIndex("by_conversation_author_state_and_seq", (q) =>
			q
				.eq("conversationId", conversation._id)
				.eq("authorProfileId", member.profileId)
				.eq("state", "blocked")
		)
		.order("desc");
	let newest: Item | null = null;
	for (const items of [released, blocked]) {
		for await (const item of items) {
			if (item.type === "message" && visibleTo(item, member)) {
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
	{ conversation, member }: Reading,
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
	membership: Reading,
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
	return {
		...result,
		page: await withPrivate(ctx, membership, result.page, stretch),
	};
}

/** These shared items, newest first, with what only this member sees between them. */
async function withPrivate(
	ctx: QueryCtx,
	membership: Reading,
	page: Item[],
	stretch: Stretch
): Promise<Item[]> {
	const [cards, own] = await Promise.all([
		privateCardsIn(ctx, membership, stretch),
		ownUnreleasedIn(ctx, membership, stretch),
	]);
	// A card has the `seq` of the message it stands beside, and stays ahead of it.
	return [...cards, ...own, ...page].sort((a, b) => b.seq - a.seq);
}

/**
 * Items shared by everyone on each side of the one a page is around. As they scroll, the next
 * page is around the last item of this one, and has to hold all that is still on their screen.
 * More wouldn't fit in what a query may read, were each the longest message quoting another.
 */
const AROUND = 35;

/**
 * The page with this item in the middle, newest first, as `pageFor` would give that part. For one
 * the member can be shown (`itemFor`, `quotes.ts`).
 */
export async function pageAround(
	ctx: QueryCtx,
	membership: Reading,
	{ seq }: Item
) {
	const newer = await sharedItems(ctx, membership, seq)
		.order("asc")
		.take(AROUND + 1);
	const older = await sharedItems(ctx, membership, undefined, seq)
		.order("desc")
		// The item itself is one of them, unless only this member has it.
		.take(AROUND + 2);
	const hasNewer = newer.length > AROUND;
	const hasOlder = older.length > AROUND + 1;
	const page = [
		...newer.slice(0, AROUND).reverse(),
		...older.slice(0, AROUND + 1),
	];
	return {
		hasNewer,
		hasOlder,
		page: await withPrivate(ctx, membership, page, {
			before: newer[AROUND]?.seq ?? Number.POSITIVE_INFINITY,
			from:
				(hasOlder ? page.at(-1)?.seq : undefined) ??
				membership.member.joinedAtSeq,
		}),
	};
}

/** What a page covers: down from the page before it, so each private item is in just one. */
async function stretchOf(
	ctx: QueryCtx,
	membership: Reading,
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
