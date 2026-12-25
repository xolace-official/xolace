import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { type Membership, membershipOf } from "./conversations";

/**
 * How many messages a person hasn't read. Each person's count is stored, not worked out as
 * `lastOrdinal - readOrdinal`: their own messages take ordinals too, and one can be released
 * after a message they haven't seen.
 */

/** Chats the badge adds up. Past it, those with the fewest unread are left out. */
const BADGE_CHATS = 100;

const stateFor = (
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

/** Counts a message just released as unread for every member but its author. */
export async function countForOthers(
	ctx: MutationCtx,
	{ authorProfileId, conversationId }: Doc<"chat_items">
): Promise<void> {
	const members = ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId)
		);
	for await (const { profileId, state } of members) {
		if (profileId === authorProfileId || state !== "active") {
			continue;
		}
		const theirs = await stateFor(ctx, conversationId, profileId);
		if (theirs) {
			await ctx.db.patch("chat_states", theirs._id, {
				unread: (theirs.unread ?? 0) + 1,
			});
		}
	}
}

/** What this member has still to read of the conversation. */
export async function unreadOf(
	ctx: QueryCtx,
	{ conversation, member }: Membership
): Promise<{ markedUnread: boolean; unread: number }> {
	const state = await stateFor(ctx, conversation._id, member.profileId);
	return {
		markedUnread: state?.markedUnread ?? false,
		unread: state?.unread ?? 0,
	};
}

/**
 * The number for the app icon: what this person has still to read in every conversation that
 * isn't ended, muted ones too, and in the announcements. Reads only the conversations with
 * something unread, and not without limit, since it runs for everyone, all the time.
 */
export async function unreadInAll(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<number> {
	let total = await unreadAnnouncements(ctx, profileId);
	const states = await ctx.db
		.query("chat_states")
		.withIndex("by_profile_and_unread", (q) =>
			q.eq("profileId", profileId).gt("unread", 0)
		)
		.order("desc")
		.take(BADGE_CHATS);
	for (const { conversationId, unread } of states) {
		const membership = await membershipOf(ctx, conversationId, profileId);
		if (membership && membership.conversation.status !== "closed") {
			total += unread ?? 0;
		}
	}
	return total;
}

/**
 * Announcements have no members to count for, and nobody reading them writes one: every one
 * released past the person's read position is unread, and all of them until they first open it.
 */
async function unreadAnnouncements(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<number> {
	const announcements = await ctx.db
		.query("chat_conversations")
		.withIndex("by_kind_status_and_lastItemAt", (q) =>
			q.eq("kind", "announcements").eq("status", "open")
		)
		.first();
	if (!announcements) {
		return 0;
	}
	const state = await stateFor(ctx, announcements._id, profileId);
	return announcements.lastOrdinal - (state?.readOrdinal ?? 0);
}

/**
 * The person has seen the timeline up to this item. The position never moves back, so a read
 * that comes late, twice or from another device only clears their own "marked unread". An item with no ordinal (still
 * pending, blocked, or a private card) or from another conversation changes nothing.
 */
export async function markReadThrough(
	ctx: MutationCtx,
	{ conversation, member }: Membership,
	throughItemId: Id<"chat_items">
): Promise<void> {
	const item = await ctx.db.get("chat_items", throughItemId);
	const state = await stateFor(ctx, conversation._id, member.profileId);
	if (
		!state ||
		item?.conversationId !== conversation._id ||
		item.ordinal === undefined
	) {
		return;
	}
	if (item.ordinal > state.readOrdinal) {
		await ctx.db.patch("chat_states", state._id, {
			markedUnread: undefined,
			readOrdinal: item.ordinal,
			readSeq: Math.max(state.readSeq, item.seq),
			unread: await othersAfter(ctx, state, item.ordinal),
		});
	} else if (state.markedUnread) {
		await ctx.db.patch("chat_states", state._id, { markedUnread: undefined });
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

/**
 * Others' messages released after this point: the few that came as the read was on its way.
 * No more than were unread, so it stops there, and reads nothing when none were.
 */
async function othersAfter(
	ctx: QueryCtx,
	{ conversationId, profileId, unread = 0 }: Doc<"chat_states">,
	ordinal: number
): Promise<number> {
	let count = 0;
	if (unread === 0) {
		return count;
	}
	for await (const item of ctx.db
		.query("chat_items")
		.withIndex("by_conversation_and_ordinal", (q) =>
			q.eq("conversationId", conversationId).gt("ordinal", ordinal)
		)) {
		if (item.type === "message" && item.authorProfileId !== profileId) {
			count += 1;
			if (count === unread) {
				break;
			}
		}
	}
	return count;
}
