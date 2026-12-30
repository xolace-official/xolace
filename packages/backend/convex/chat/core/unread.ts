import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { type Membership, membershipOf } from "./conversations";

/**
 * How many messages a person hasn't read. Each person's count is stored, not worked out as
 * `lastOrdinal - readOrdinal`: their own messages take ordinals too, and one can be released
 * after a message they haven't seen.
 */

type Item = Doc<"chat_items">;

/** The most a count is stored as. It stands for this many or more: a row says "99+". */
const MOST_UNREAD = 100;
/** Items one recount reads. */
const RECOUNT_ITEMS = 500;
/** Items looked through for the one a chat is read through from its row. */
const LAST_ITEMS = 50;
/** Chats the badge adds up. Past it, those with the fewest unread are left out. */
const BADGE_CHATS = 100;

export const stateFor = (
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	profileId: Id<"emotional_profiles">
) =>
	ctx.db
		.query("chat_states")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();

const statesIn = (ctx: QueryCtx, conversationId: Id<"chat_conversations">) =>
	ctx.db
		.query("chat_states")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId)
		);

/** Everyone still in the conversation. Those who left aren't counted for. */
async function activeStates(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<Doc<"chat_states">[]> {
	const states: Doc<"chat_states">[] = [];
	for await (const { profileId, state } of ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId)
		)) {
		const theirs =
			state === "active" && (await stateFor(ctx, conversationId, profileId));
		if (theirs) {
			states.push(theirs);
		}
	}
	return states;
}

/**
 * Counts a message as unread for every member but its author, in the mutation that releases
 * it, so it is counted once. One deleted while it was held isn't. It also brings the chat back
 * for those who archived it, and nothing else does (`core/archive.ts`).
 */
export async function countForOthers(
	ctx: MutationCtx,
	item: Item
): Promise<void> {
	for (const { _id, profileId, unread = 0 } of await activeStates(
		ctx,
		item.conversationId
	)) {
		if (!isUnreadTo(profileId, item)) {
			continue;
		}
		await ctx.db.patch("chat_states", _id, {
			archivedAt: undefined,
			unread: Math.min(unread + 1, MOST_UNREAD),
		});
	}
}

/**
 * Takes a message that was deleted or hidden out of the count of everyone who hadn't read it. In
 * an ended chat, takes off the mark that stood for the count, once nothing is left to read.
 * Call it after the item is patched, in the same mutation. Calling it again changes nothing.
 */
export async function recountUnread(
	ctx: MutationCtx,
	itemId: Id<"chat_items">
): Promise<void> {
	const item = await ctx.db.get("chat_items", itemId);
	if (item?.ordinal === undefined) {
		return;
	}
	for await (const state of statesIn(ctx, item.conversationId)) {
		if (state.readOrdinal >= item.ordinal) {
			continue;
		}
		if (state.unread) {
			await ctx.db.patch("chat_states", state._id, {
				unread: await othersAfter(ctx, state, state.readOrdinal),
			});
		} else if (
			state.unreadAtEnd &&
			(await othersAfter(ctx, state, state.readOrdinal, 1)) === 0
		) {
			await ctx.db.patch("chat_states", state._id, UNMARKED);
		}
	}
}

const UNMARKED = { markedUnread: undefined, unreadAtEnd: undefined };

/**
 * Clears everyone's count as a chat ends, and marks it unread for those who had one: the row
 * keeps a dot until they read what was left. The badge leaves out ended chats, and this keeps
 * them from taking up its places. Call it in the mutation that closes the conversation.
 */
export async function stopCounting(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">
): Promise<void> {
	for await (const state of statesIn(ctx, conversationId)) {
		if (state.unread) {
			await ctx.db.patch("chat_states", state._id, {
				markedUnread: true,
				unread: 0,
				unreadAtEnd: state.markedUnread ? undefined : state.unread,
			});
		}
	}
}

/**
 * Takes that mark off for everyone, once nothing of what they hadn't read is left: the person who
 * wrote it is gone. A mark they made themselves stays.
 */
export async function clearEndMarks(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">
): Promise<void> {
	for await (const state of statesIn(ctx, conversationId)) {
		if (state.unreadAtEnd) {
			await ctx.db.patch("chat_states", state._id, UNMARKED);
		}
	}
}

/**
 * Counts afresh for everyone in the conversation, from where each had read to. Call it in the
 * mutation that reopens a chat or lets a member back in, once the rows say so. In a
 * chat that is still ended it does nothing. The mark that ending it left goes: the count says it.
 */
export async function startCounting(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">
): Promise<void> {
	const conversation = await ctx.db.get("chat_conversations", conversationId);
	if (!conversation || conversation.status === "closed") {
		return;
	}
	for (const state of await activeStates(ctx, conversationId)) {
		await ctx.db.patch("chat_states", state._id, {
			...(state.unreadAtEnd && UNMARKED),
			unread: await othersAfter(
				ctx,
				state,
				state.readOrdinal,
				MOST_UNREAD,
				// What they had as it ended, or have, since one that only rested went on counting. With
				// nothing to go by, only what was found.
				state.unreadAtEnd ?? state.unread ?? 0
			),
		});
	}
}

/** What only this member's own list says of the conversation: what they have to read, and mute. */
export async function ownStateOf(
	ctx: QueryCtx,
	{ conversation, member }: Membership
): Promise<{
	archived: boolean;
	markedUnread: boolean;
	mute?: { until?: number };
	unread: number;
}> {
	const state = await stateFor(ctx, conversation._id, member.profileId);
	return {
		archived: state?.archivedAt !== undefined,
		markedUnread: state?.markedUnread ?? false,
		mute: state?.mute,
		unread: state?.unread ?? 0,
	};
}

/**
 * What this member reads the conversation through without opening it: the others' message that
 * was released last, so a read tells what one in the open chat would. With none of theirs
 * among the last few, the last released.
 */
export async function lastToRead(
	ctx: QueryCtx,
	{ conversation, member }: Membership
): Promise<Item | undefined> {
	const latest = ctx.db
		.query("chat_items")
		.withIndex("by_conversation_and_ordinal", (q) =>
			q.eq("conversationId", conversation._id).gte("ordinal", 0)
		)
		.order("desc");
	let newest: Item | undefined;
	let looked = 0;
	// Almost always the first: a list of many chats must not read the last few of each.
	for await (const item of latest) {
		if (isUnreadTo(member.profileId, item)) {
			return item;
		}
		newest ??= item;
		looked += 1;
		if (looked === LAST_ITEMS) {
			break;
		}
	}
	return newest;
}

/**
 * Whether someone else's message was released after this item, the last of theirs that the
 * person's phone showed. With none, nothing was unread there, so anything unread now is news.
 */
export async function hasNewsAfter(
	ctx: QueryCtx,
	state: Doc<"chat_states">,
	seenItemId: Id<"chat_items"> | null
): Promise<boolean> {
	const seen = seenItemId && (await ctx.db.get("chat_items", seenItemId));
	if (seen?.conversationId === state.conversationId && seen.ordinal) {
		return (await othersAfter(ctx, state, seen.ordinal, 1)) > 0;
	}
	// Not by the mark alone: they may have made it themselves.
	return (
		Boolean(state.unread || state.markedUnread) &&
		(await othersAfter(ctx, state, state.readOrdinal, 1)) > 0
	);
}

/**
 * What this person has still to read in every conversation they are in that isn't ended, muted
 * ones too. Reads only the conversations with something unread, and not without limit, since it
 * runs for everyone, all the time. `except` is left out: the one they are reading.
 */
export async function unreadInAll(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	except?: Id<"chat_conversations">
): Promise<number> {
	let total = 0;
	const states = await ctx.db
		.query("chat_states")
		.withIndex("by_profile_and_unread", (q) =>
			q.eq("profileId", profileId).gt("unread", 0)
		)
		.order("desc")
		.take(BADGE_CHATS);
	for (const { conversationId, unread } of states) {
		if (conversationId === except) {
			continue;
		}
		const membership = await membershipOf(ctx, conversationId, profileId);
		if (membership && membership.conversation.status !== "closed") {
			total += unread ?? 0;
		}
	}
	return total;
}

/**
 * How far this member has let the others know they read, in ordinals. Whether the asker may
 * know it at all is `chat/receipts.ts`'s to say.
 */
export const receiptOf = async (
	ctx: QueryCtx,
	member: Pick<Doc<"chat_members">, "conversationId" | "profileId">
): Promise<number | undefined> => (await receiptRow(ctx, member))?.ordinal;

/** Never their state: whoever asks would run again for all else it keeps (`chat_receipts`). */
const receiptRow = (
	ctx: QueryCtx,
	{
		conversationId,
		profileId,
	}: Pick<Doc<"chat_members">, "conversationId" | "profileId">
) =>
	ctx.db
		.query("chat_receipts")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();

/** What they let the other know goes with them. Call it wherever their state is deleted. */
export async function forgetReceipt(
	ctx: MutationCtx,
	member: Pick<Doc<"chat_members">, "conversationId" | "profileId">
): Promise<void> {
	const receipt = await receiptRow(ctx, member);
	if (receipt) {
		await ctx.db.delete("chat_receipts", receipt._id);
	}
}

/**
 * The person has seen the timeline up to this item, and the others may know if it was released
 * since `receiptsSince` (never, when null).
 * Neither position moves back. "Marked unread" goes too, unless someone else's message came after
 * the item: an ended chat has only that mark to say so. A read that was `queued` on a phone, and
 * takes them no further, leaves it: they may have marked the chat since. An item with no ordinal (still pending, blocked, or a private card)
 * or from another conversation changes nothing. True when it took them further.
 */
export async function markReadThrough(
	ctx: MutationCtx,
	{ conversation, member }: Membership,
	{
		queued,
		receiptsSince,
		throughItemId,
	}: {
		queued: boolean;
		receiptsSince: number | null;
		throughItemId: Id<"chat_items">;
	}
): Promise<boolean> {
	const item = await ctx.db.get("chat_items", throughItemId);
	const state = await stateFor(ctx, conversation._id, member.profileId);
	if (
		!state ||
		item?.conversationId !== conversation._id ||
		item.ordinal === undefined
	) {
		return false;
	}
	const isLast = item.ordinal === conversation.lastOrdinal;
	const isFurther = item.ordinal > state.readOrdinal;
	if (isFurther) {
		await ctx.db.patch("chat_states", state._id, {
			readOrdinal: item.ordinal,
			readSeq: Math.max(state.readSeq, item.seq),
			unread: isLast ? 0 : await othersAfter(ctx, state, item.ordinal),
		});
	}
	if (
		state.markedUnread &&
		(isFurther || !queued) &&
		(isLast || (await othersAfter(ctx, state, item.ordinal, 1)) === 0)
	) {
		await ctx.db.patch("chat_states", state._id, UNMARKED);
	}
	if (receiptsSince !== null && (item.releasedAt ?? 0) >= receiptsSince) {
		await tellReadThrough(ctx, state, item.ordinal);
	}
	return isFurther;
}

/** Lets the other know they read this far. It never moves back. */
async function tellReadThrough(
	ctx: MutationCtx,
	{ conversationId, profileId }: Doc<"chat_states">,
	ordinal: number
): Promise<void> {
	const receipt = await receiptRow(ctx, { conversationId, profileId });
	if (!receipt) {
		await ctx.db.insert("chat_receipts", {
			conversationId,
			ordinal,
			profileId,
		});
	} else if (ordinal > receipt.ordinal) {
		await ctx.db.patch("chat_receipts", receipt._id, { ordinal });
	}
}

/** Shows the conversation as unread in the person's own list. Their count doesn't change. */
export async function markUnreadFor(
	ctx: MutationCtx,
	{ conversation, member }: Membership
): Promise<void> {
	const state = await stateFor(ctx, conversation._id, member.profileId);
	if (state && !state.markedUnread) {
		await ctx.db.patch("chat_states", state._id, { markedUnread: true });
	}
}

/** Whether pushes about it only change the number on their icon, for now or for good. */
export const isMuted = (
	state: Doc<"chat_states"> | null,
	now: number
): boolean =>
	state?.mute !== undefined &&
	(state.mute.until ?? Number.POSITIVE_INFINITY) > now;

/** They were just told of this item with a push that sounds. */
export const markPushed = (
	ctx: MutationCtx,
	{ _id }: Doc<"chat_states">,
	now: number,
	itemId: Id<"chat_items">
): Promise<void> =>
	ctx.db.patch("chat_states", _id, {
		lastPushedAt: now,
		lastPushedItemId: itemId,
	});

/**
 * Whether someone who has read this far has read what that push was about. An event has the
 * ordinal of the message before it: only between those two does `seq` say which came later.
 */
export async function isPushedRead(
	ctx: QueryCtx,
	{ conversationId, lastPushedItemId }: Doc<"chat_states">,
	throughItemId: Id<"chat_items">
): Promise<boolean> {
	const through = await ctx.db.get("chat_items", throughItemId);
	if (
		through?.conversationId !== conversationId ||
		through.ordinal === undefined
	) {
		return false;
	}
	const pushed =
		lastPushedItemId && (await ctx.db.get("chat_items", lastPushedItemId));
	const { ordinal = 0, seq = 0 } = pushed || {};
	return (
		through.ordinal > ordinal ||
		(through.ordinal === ordinal && through.seq >= seq)
	);
}

/** They have read what it was about, so the next may sound at once. */
export const forgetPushed = (
	ctx: MutationCtx,
	{ _id }: Doc<"chat_states">
): Promise<void> =>
	ctx.db.patch("chat_states", _id, {
		lastPushedAt: undefined,
		lastPushedItemId: undefined,
	});

/** Mutes it, or with no `mute` turns it back on. It is counted as unread all the same. */
export async function muteFor(
	ctx: MutationCtx,
	{ conversation, member }: Membership,
	mute: Doc<"chat_states">["mute"]
): Promise<void> {
	const state = await stateFor(ctx, conversation._id, member.profileId);
	if (state) {
		await ctx.db.patch("chat_states", state._id, { mute });
	}
}

/**
 * Others' messages released after this point, counted again, up to `most`: no more than were
 * unread, unless the count was stopped. Past `RECOUNT_ITEMS` it says `past`, or what it found if
 * that is more: right again once they read to the end.
 */
async function othersAfter(
	ctx: QueryCtx,
	{ conversationId, profileId, unread = 0 }: Doc<"chat_states">,
	ordinal: number,
	most = unread,
	past = most
): Promise<number> {
	if (most === 0) {
		return 0;
	}
	let count = 0;
	let read = 0;
	for await (const item of ctx.db
		.query("chat_items")
		.withIndex("by_conversation_and_ordinal", (q) =>
			q.eq("conversationId", conversationId).gt("ordinal", ordinal)
		)) {
		read += 1;
		if (isUnreadTo(profileId, item)) {
			count += 1;
		}
		if (count === most) {
			return most;
		}
		if (read === RECOUNT_ITEMS) {
			return Math.max(count, past);
		}
	}
	return count;
}

/** A released item is unread to this person until they read past it. */
const isUnreadTo = (
	profileId: Id<"emotional_profiles">,
	{ authorProfileId, deletedAt, hidden, type }: Item
) =>
	type === "message" && authorProfileId !== profileId && !(deletedAt || hidden);
