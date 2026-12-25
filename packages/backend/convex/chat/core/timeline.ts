import type { PaginationOptions } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";

type Item = Doc<"chat_items">;
type ConversationId = Id<"chat_conversations">;

const SCHEMA_VERSION = 1;

async function loadConversation(ctx: QueryCtx, conversationId: ConversationId) {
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

/** A member's message, pending: only they see it until `releaseMessage`. */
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
): Promise<Id<"chat_items">> {
	const { lastSeq } = await loadConversation(ctx, args.conversationId);
	const seq = lastSeq + 1;
	await ctx.db.patch("chat_conversations", args.conversationId, {
		lastSeq: seq,
	});
	return await ctx.db.insert("chat_items", {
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
}

/**
 * Lets everyone see a pending message: it counts as unread for the others, and
 * its author has read up to it.
 */
export async function releaseMessage(
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	now: number
): Promise<Item> {
	const item = await ctx.db.get("chat_items", itemId);
	if (item?.state !== "pending") {
		throw new Error("Only a pending message can be released");
	}
	const conversation = await loadConversation(ctx, item.conversationId);
	const released = {
		ordinal: conversation.lastOrdinal + 1,
		releasedAt: now,
		state: "released" as const,
	};
	await ctx.db.patch("chat_items", itemId, released);
	await ctx.db.patch("chat_conversations", conversation._id, {
		lastItemAt: now,
		lastOrdinal: released.ordinal,
		revision: conversation.revision + 1,
	});
	if (item.authorProfileId) {
		await advanceRead(ctx, conversation._id, item.authorProfileId, {
			readOrdinal: released.ordinal,
			readSeq: item.seq,
		});
	}
	return { ...item, ...released };
}

/** Moves a person's read position forward, never back. */
async function advanceRead(
	ctx: MutationCtx,
	conversationId: ConversationId,
	profileId: Id<"emotional_profiles">,
	to: Pick<Doc<"chat_states">, "readOrdinal" | "readSeq">
) {
	const state = await ctx.db
		.query("chat_states")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();
	if (state) {
		await ctx.db.patch("chat_states", state._id, {
			readOrdinal: Math.max(state.readOrdinal, to.readOrdinal),
			readSeq: Math.max(state.readSeq, to.readSeq),
		});
	}
}

/** What this member may see: nothing meant for another, or not yet let through. */
function visibleTo(item: Item, member: Membership["member"]): boolean {
	const theirs = item.authorProfileId === member.profileId;
	const forThem =
		item.audience === undefined || item.audience === member.profileId;
	return forThem && (theirs || item.state === "released");
}

/** Whether this item is in the member's conversation, and theirs to see. */
export async function canSee(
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
		.withIndex("by_conversation_and_seq", (q) =>
			q.eq("conversationId", conversation._id).gte("seq", member.joinedAtSeq)
		)
		.order("desc");

/** The newest item this member may see. */
export async function lastItemFor(
	ctx: QueryCtx,
	membership: Membership
): Promise<Item | null> {
	for await (const item of timelineOf(ctx, membership)) {
		if (visibleTo(item, membership.member)) {
			return item;
		}
	}
	return null;
}

/** A page of the timeline, newest first: what this member may see of it. */
export async function pageFor(
	ctx: QueryCtx,
	membership: Membership,
	paginationOpts: PaginationOptions
) {
	const result = await timelineOf(ctx, membership).paginate(paginationOpts);
	return {
		...result,
		page: result.page.filter((item) => visibleTo(item, membership.member)),
	};
}
