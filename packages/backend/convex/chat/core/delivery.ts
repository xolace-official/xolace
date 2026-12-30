import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { placeInLists } from "./conversations";
import { loadConversation, textOf } from "./timeline";
import { endTypingOf } from "./typing";
import { countForOthers } from "./unread";

type Item = Doc<"chat_items">;
type Member = Doc<"chat_members">;

/**
 * Where a message goes from pending (ADR 0017): released to everyone, or blocked and its
 * author's only. The first of the two to run decides; every later call does nothing, and
 * says so with false.
 */

/** Why nothing more goes out here, if nothing does. */
export const stoppedBy = ({ lock, status }: Doc<"chat_conversations">) => {
	if (status === "closed") {
		return "ended";
	}
	if (lock) {
		return "locked";
	}
	return status === "open" ? null : "resting";
};

/**
 * Lets everyone see a pending message, and counts it as unread for the others. Its author's
 * own read position stays where it is: they may not have seen what was released before it.
 * Only while the conversation is open: one that was locked, rested or ended meanwhile keeps it its
 * author's.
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
	const stopped = stoppedBy(conversation);
	if (stopped) {
		await blockMessage(ctx, itemId, stopped);
		return false;
	}
	const ordinal = conversation.lastOrdinal + 1;
	await ctx.db.patch("chat_items", itemId, {
		ordinal,
		releasedAt: now,
		state: "released",
	});
	await ctx.db.patch("chat_conversations", conversation._id, {
		lastItemAt: now,
		lastOrdinal: ordinal,
		lastSeq: Math.max(conversation.lastSeq, item.seq),
		revision: conversation.revision + 1,
	});
	await countForOthers(ctx, item);
	await placeInLists(ctx, conversation._id);
	const { authorProfileId, conversationId, createdAt } = item;
	if (authorProfileId) {
		await endTypingOf(
			ctx,
			{ conversationId, profileId: authorProfileId },
			createdAt
		);
	}
	return true;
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

/** This author's blocked message, or null for any other. */
export async function blockedBy(
	ctx: QueryCtx,
	args: {
		authorProfileId: Id<"emotional_profiles">;
		conversationId: Id<"chat_conversations">;
		itemId: Id<"chat_items">;
	}
): Promise<Item | null> {
	const item = await ctx.db.get("chat_items", args.itemId);
	return item?.state === "blocked" &&
		item.authorProfileId === args.authorProfileId &&
		item.conversationId === args.conversationId
		? item
		: null;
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

/**
 * What was said with this message, `text`, and the `count` messages before it, oldest first:
 * those everyone here can read, and its author's own that are still pending. Sent in quick
 * succession, each is checked before the one before it is out, and contact details split across
 * them would never be read whole.
 */
export async function messageInContext(
	ctx: QueryCtx,
	item: Item,
	text: string,
	count: number
): Promise<{ earlier: Said[]; message: Said } | null> {
	const message = await saidIn(ctx, item, text);
	const { authorProfileId, conversationId, seq } = item;
	if (!(message && authorProfileId)) {
		return null;
	}
	const released = ctx.db
		.query("chat_items")
		.withIndex("by_conversation_state_and_seq", (q) =>
			q
				.eq("conversationId", conversationId)
				.eq("state", "released")
				.lt("seq", seq)
		)
		.order("desc");
	const pending = await ctx.db
		.query("chat_items")
		.withIndex("by_conversation_author_state_and_seq", (q) =>
			q
				.eq("conversationId", conversationId)
				.eq("authorProfileId", authorProfileId)
				.eq("state", "pending")
				.lt("seq", seq)
		)
		.order("desc")
		.take(count);
	const before: { said: Said; seq: number }[] = [];
	const add = async (other: Item) => {
		const isRead =
			other.audience === undefined && !other.deletedAt && !other.hidden;
		const said = isRead && (await saidIn(ctx, other));
		if (said) {
			before.push({ said, seq: other.seq });
		}
	};
	for (const other of pending) {
		await add(other);
	}
	const most = before.length + count;
	for await (const other of released) {
		if (before.length === most) {
			break;
		}
		await add(other);
	}
	const earlier = before
		.sort((one, two) => one.seq - two.seq)
		.slice(-count)
		.map(({ said }) => said);
	return { earlier, message };
}

/** Null for a card, a timeline event, and anyone but a member. */
async function saidIn(
	ctx: QueryCtx,
	item: Item,
	text = textOf(item)
): Promise<Said | null> {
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
	return by && { by, text };
}
