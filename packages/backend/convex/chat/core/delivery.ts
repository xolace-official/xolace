import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { loadConversation, textOf } from "./timeline";

type Item = Doc<"chat_items">;
type Member = Doc<"chat_members">;

/**
 * Where a message goes from pending (ADR 0017): released to everyone, or blocked and its
 * author's only. The first of the two to run decides; every later call does nothing, and
 * says so with false.
 */

/**
 * Lets everyone see a pending message: it counts as unread for the others, and its author
 * has read up to it.
 */
export async function releaseMessage(
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	now: number
): Promise<boolean> {
	const item = await ctx.db.get("chat_items", itemId);
	if (item?.state !== "pending") {
		return false;
	}
	const conversation = await loadConversation(ctx, item.conversationId);
	const ordinal = conversation.lastOrdinal + 1;
	await ctx.db.patch("chat_items", itemId, {
		ordinal,
		releasedAt: now,
		state: "released",
	});
	await ctx.db.patch("chat_conversations", conversation._id, {
		lastItemAt: now,
		lastOrdinal: ordinal,
		revision: conversation.revision + 1,
	});
	if (item.authorProfileId) {
		await advanceRead(ctx, item.conversationId, item.authorProfileId, {
			readOrdinal: ordinal,
			readSeq: item.seq,
		});
	}
	return true;
}

/** Moves a person's read position forward, never back. */
async function advanceRead(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">,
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

/** Keeps a pending message from everyone but its author. Nothing the others read moves. */
export async function blockMessage(
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	blockReason: NonNullable<Item["blockReason"]>
): Promise<boolean> {
	const item = await ctx.db.get("chat_items", itemId);
	if (item?.state !== "pending") {
		return false;
	}
	await ctx.db.patch("chat_items", itemId, { blockReason, state: "blocked" });
	return true;
}

/** Takes a blocked message away from its author too. Does nothing to any other message. */
export async function dismissBlocked(
	ctx: MutationCtx,
	args: {
		authorProfileId: Id<"emotional_profiles">;
		conversationId: Id<"chat_conversations">;
		itemId: Id<"chat_items">;
		now: number;
	}
): Promise<void> {
	const item = await ctx.db.get("chat_items", args.itemId);
	if (
		item?.state === "blocked" &&
		item.authorProfileId === args.authorProfileId &&
		item.conversationId === args.conversationId
	) {
		await ctx.db.patch("chat_items", item._id, { deletedAt: args.now });
	}
}

/** A message, if it is still there. */
export const messageById = (
	ctx: QueryCtx,
	itemId: Id<"chat_items">
): Promise<Item | null> => ctx.db.get("chat_items", itemId);

/** The messages waiting since `before` or longer, the oldest first. */
export const pendingSince = (
	ctx: QueryCtx,
	before: number,
	limit: number
): Promise<Item[]> =>
	ctx.db
		.query("chat_items")
		.withIndex("by_state_and_createdAt", (q) =>
			q.eq("state", "pending").lte("createdAt", before)
		)
		.take(limit);

/** What was said, and the member who said it. */
export interface Said {
	by: Pick<Member, "nameShown" | "role">;
	text: string;
}

/** A message with the `count` before it that everyone here can read, oldest first. */
export async function messageInContext(
	ctx: QueryCtx,
	itemId: Id<"chat_items">,
	count: number
): Promise<{ earlier: Said[]; message: Said } | null> {
	const item = await ctx.db.get("chat_items", itemId);
	const message = item && (await saidIn(ctx, item));
	if (!(item && message)) {
		return null;
	}
	const before = ctx.db
		.query("chat_items")
		.withIndex("by_conversation_state_and_seq", (q) =>
			q
				.eq("conversationId", item.conversationId)
				.eq("state", "released")
				.lt("seq", item.seq)
		)
		.order("desc");
	const earlier: Said[] = [];
	for await (const other of before) {
		if (earlier.length === count) {
			break;
		}
		const readByAll =
			other.audience === undefined && !other.deletedAt && !other.hidden;
		const said = readByAll && (await saidIn(ctx, other));
		if (said) {
			earlier.unshift(said);
		}
	}
	return { earlier, message };
}

/** Null for a card, a timeline event, and anyone but a member. */
async function saidIn(ctx: QueryCtx, item: Item): Promise<Said | null> {
	const { authorProfileId, conversationId } = item;
	if (item.type !== "message" || !authorProfileId) {
		return null;
	}
	const by = await ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", authorProfileId)
		)
		.unique();
	return by && { by, text: textOf(item) };
}
