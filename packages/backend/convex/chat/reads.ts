import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { queryNowArg, serverNow } from "../lib/queryClock";
import {
	blockedOnStreamWith,
	memberAvatar,
	talkedBeforeFlip,
} from "../xolacers/read";
import { badgeOf } from "./badge";
import {
	announcementsReadBy,
	latestAnnouncement,
	markAnnouncementsRead,
} from "./core/announcements";
import { archivedPageFor, countArchived } from "./core/archive";
import { blockedByThem } from "./core/blocks";
import {
	conversationIdIn,
	counterpartOf,
	type Membership,
	membershipOf,
	membershipsOf,
	type Reading,
} from "./core/conversations";
import { openEditsBy } from "./core/edits";
import { itemFor, quotedIn } from "./core/quotes";
import { reactionsOn } from "./core/reactions";
import { countsFor } from "./core/reactionTotals";
import {
	lastItemFor,
	lastMessageFor,
	pageAround,
	pageFor,
} from "./core/timeline";
import {
	lastToRead,
	markReadThrough,
	markUnreadFor,
	ownStateOf,
} from "./core/unread";
import {
	chatLive,
	chatNotFound,
	readerOf,
	requireChat,
	requireMembership,
	requireReading,
} from "./live";
import { isBanned } from "./moderation/restrictions";
import { isWaiting } from "./moderation/returning";
import {
	canReactToAnnouncements,
	composerOf,
	composerValidator,
	readOnly,
	standingOf,
} from "./policy";
import { maySoundAgain, tellOtherPhones } from "./push";
import { receiptsFor, receiptsSince } from "./receipts";
import {
	conversationKindValidator,
	conversationStatusValidator,
	memberRoleValidator,
} from "./validators";
import { itemView, itemViewValidator } from "./view";

const INBOX_LIMIT = 200;
/** The most the Archived row counts. It stands for this many or more. */
const MOST_ARCHIVED = 100;
/** For someone banned, who has nothing to page through. */
const NO_PAGE = { continueCursor: "", isDone: true, page: [] };

const counterpartValidator = v.object({
	avatarUrl: v.optional(v.string()),
	/** Their account is deleted. `nameShown` says so, and nobody is left to block or to rate. */
	deleted: v.optional(v.boolean()),
	nameShown: v.string(),
});

async function counterpartView(
	ctx: QueryCtx,
	counterpart: Doc<"chat_members"> | null
): Promise<Infer<typeof counterpartValidator> | null> {
	if (counterpart?.state === "account_deleted") {
		// Nor the picture that stands for someone who has chosen none.
		return { deleted: true, nameShown: counterpart.nameShown };
	}
	return (
		counterpart && {
			avatarUrl: await memberAvatar(ctx, counterpart),
			nameShown: counterpart.nameShown,
		}
	);
}

/** For anyone, signed in or not. */
export const status = query({
	args: {},
	handler: async (ctx) => {
		const live = chatLive();
		const identity = live ? await ctx.auth.getUserIdentity() : null;
		const user =
			identity &&
			(await ctx.db
				.query("users")
				.withIndex("by_token", (q) =>
					q.eq("tokenIdentifier", identity.tokenIdentifier)
				)
				.unique());
		if (user && (await isBanned(ctx, user.emotionalProfileId))) {
			return { banned: true, live };
		}
		return {
			live: live && !(user && (await isWaiting(ctx, user.emotionalProfileId))),
		};
	},
	returns: v.object({
		/** Xolace took chat off this account: every query here says that there is nothing. */
		banned: v.optional(v.boolean()),
		live: v.boolean(),
	}),
});

const headerFields = {
	conversationId: v.id("chat_conversations"),
	counterpart: v.union(v.null(), counterpartValidator),
	kind: conversationKindValidator,
	revision: v.number(),
	status: conversationStatusValidator,
};

const inboxRowValidator = v.object({
	...headerFields,
	lastItem: v.union(v.null(), itemViewValidator),
	lastItemAt: v.number(),
	/** The last item is the caller's own message, and a read receipt says it was read. */
	lastItemRead: v.boolean(),
	/**
	 * When the last message was written, while `lastItem` is an event: one that this phone couldn't
	 * send still shows on the row, until a later message.
	 */
	lastMessageAt: v.optional(v.number()),
	/** They marked it unread, or it ended before they read it: shown as unread, with no count. */
	markedUnread: v.boolean(),
	/**
	 * They muted it, until then or, without `until`, until they turn it back on. It is still here
	 * once that has passed: the phone compares it with its own clock, which a query can't read.
	 */
	mute: v.optional(v.object({ until: v.optional(v.number()) })),
	/** What to mark the chat as read through from its row. Absent while nothing here is unread. */
	readThrough: v.optional(
		v.object({ itemId: v.id("chat_items"), ordinal: v.number() })
	),
	/** Released messages from others that the caller hasn't read. 100 stands for that or more. */
	unread: v.number(),
});

/** `endedWith`: whom a block on Stream ended every chat with, for a list, which looks once. */
async function headerOf(
	ctx: QueryCtx,
	membership: Membership,
	endedWith?: ReadonlySet<Id<"emotional_profiles">>
) {
	const { conversation } = membership;
	const counterpart = await counterpartOf(ctx, membership);
	let { status: standing } = conversation;
	if (!endedWith) {
		standing = await standingOf(ctx, conversation);
	} else if (counterpart && endedWith.has(counterpart.profileId)) {
		standing = "closed";
	}
	return {
		conversationId: conversation._id,
		counterpart: await counterpartView(ctx, counterpart),
		kind: conversation.kind,
		revision: conversation.revision,
		status: standing,
	};
}

async function readThroughOf(ctx: QueryCtx, membership: Membership) {
	const item = await lastToRead(ctx, membership);
	return item && { itemId: item._id, ordinal: item.ordinal ?? 0 };
}

/** The rows of these chats, in this order. */
async function rowsOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	memberships: Membership[]
) {
	const theirReadOrdinal = await receiptsFor(ctx, profileId);
	const endedWith = await blockedOnStreamWith(ctx, profileId);
	const rows: Infer<typeof inboxRowValidator>[] = [];
	for (const membership of memberships) {
		const { archived: _, ...state } = await ownStateOf(ctx, membership);
		const newest = await lastItemFor(ctx, membership);
		const lastMessage =
			newest?.type === "event" ? await lastMessageFor(ctx, membership) : null;
		// What wasn't sent isn't hidden by the chat resting or ending after it.
		const lastItem = lastMessage?.state === "blocked" ? lastMessage : newest;
		const own =
			lastItem?.type === "message" && lastItem.authorProfileId === profileId;
		rows.push({
			...(await headerOf(ctx, membership, endedWith)),
			...state,
			lastItem: lastItem && itemView(lastItem, profileId),
			lastItemAt: membership.conversation.lastItemAt,
			lastItemRead:
				own &&
				lastItem.ordinal !== undefined &&
				lastItem.ordinal <= ((await theirReadOrdinal(membership)) ?? 0),
			lastMessageAt: lastMessage?.createdAt,
			readThrough:
				state.unread || state.markedUnread
					? await readThroughOf(ctx, membership)
					: undefined,
		});
	}
	return rows;
}

/** The announcements' row, once something was announced. */
async function announcementsRow(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<Infer<typeof inboxRowValidator>[]> {
	const latest = await latestAnnouncement(ctx, profileId);
	if (!latest) {
		return [];
	}
	const { conversationId, item, revision, unread } = latest;
	return [
		{
			conversationId,
			counterpart: null,
			kind: "announcements",
			lastItem: itemView(item, profileId),
			lastItemAt: item.createdAt,
			lastItemRead: false,
			markedUnread: false,
			readThrough: unread
				? { itemId: item._id, ordinal: item.ordinal ?? 0 }
				: undefined,
			revision,
			status: "open",
			unread,
		},
	];
}

/** Connect's rows, the latest first, without the archived, and with the announcements' ahead. */
export const inbox = query({
	args: {},
	handler: async (ctx) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return [];
		}
		const { profile } = caller;
		return [
			...(await announcementsRow(ctx, profile._id)),
			...(await rowsOf(
				ctx,
				profile._id,
				await membershipsOf(ctx, profile._id, INBOX_LIMIT)
			)),
		];
	},
	returns: v.array(inboxRowValidator),
});

/** The archived chats, the last archived first. */
export const archived = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return NO_PAGE;
		}
		const { profile } = caller;
		const result = await archivedPageFor(ctx, profile._id, paginationOpts);
		return { ...result, page: await rowsOf(ctx, profile._id, result.page) };
	},
	returns: paginationResultValidator(inboxRowValidator),
});

/** For the Archived row above the chats. 100 stands for that or more. */
export const archivedCount = query({
	args: {},
	handler: async (ctx) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return { count: 0 };
		}
		const { profile } = caller;
		return { count: await countArchived(ctx, profile._id, MOST_ARCHIVED) };
	},
	returns: v.object({ count: v.number() }),
});

/**
 * The number for the app icon and Connect's tab. With `except`, the chat they are reading, it
 * is the one on that chat's back button.
 */
export const badge = query({
	args: { except: v.optional(v.id("chat_conversations")) },
	handler: async (ctx, { except }) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return { unread: 0 };
		}
		const { profile } = caller;
		return {
			unread: await badgeOf(ctx, profile._id, except),
		};
	},
	returns: v.object({ unread: v.number() }),
});

const threadValidator = v.object({
	...headerFields,
	/** On the announcements: the caller may react to one, and take it back. */
	canReact: v.optional(v.boolean()),
	composer: composerValidator,
	/** They talked on Stream before: the timeline starts later than the two of them did. */
	historyBeforeFlip: v.optional(v.boolean()),
	/**
	 * What the caller is in it: only its Xolacer can rest and end a chat. In the announcements,
	 * which have no members, `participant`.
	 */
	role: memberRoleValidator,
	/**
	 * The caller's own messages up to this `ordinal` were read. Absent when nothing was, and
	 * when either person has read receipts off: the app can't tell which.
	 */
	theirReadOrdinal: v.optional(v.number()),
	/**
	 * For a seeker, whose page they can open from the chat. Absent once they blocked them, which
	 * takes the page away too, or the Xolacer's account is deleted.
	 */
	xolacerProfileId: v.optional(v.id("emotional_profiles")),
	/** The caller blocked the other person. The other is never told, so never read as a reason. */
	youBlocked: v.optional(v.boolean()),
});
type ThreadView = Infer<typeof threadValidator>;

/**
 * The same for everyone, but for whether they may react: a restriction or a block of theirs is no
 * news where nobody writes.
 */
const announcementsThread = async (
	ctx: QueryCtx,
	{
		conversation: { _id, kind, revision, status: standing },
		member: { profileId },
	}: Reading
): Promise<ThreadView> => ({
	canReact: await canReactToAnnouncements(ctx, profileId, serverNow()),
	composer: readOnly(),
	conversationId: _id,
	counterpart: null,
	kind,
	revision,
	role: "participant",
	status: standing,
});

async function xolacerFor(ctx: QueryCtx, membership: Membership) {
	if (membership.member.role !== "seeker") {
		return;
	}
	const them = await counterpartOf(ctx, membership);
	return them?.state === "account_deleted" ? undefined : them?.profileId;
}

/**
 * One conversation's header and composer. Null when it isn't the caller's to open.
 * Takes any string: a link or an old push can carry another table's id. `now` only
 * runs it again, so a restriction that has run out opens the composer.
 */
export const thread = query({
	args: { conversationId: v.string(), now: queryNowArg },
	handler: async (ctx, args): Promise<ThreadView | null> => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return null;
		}
		const { profile } = caller;
		const conversationId = conversationIdIn(ctx, args.conversationId);
		if (!conversationId) {
			return null;
		}
		const membership = await membershipOf(ctx, conversationId, profile._id);
		if (!membership) {
			const announcements = await announcementsReadBy(
				ctx,
				conversationId,
				profile._id
			);
			return announcements && (await announcementsThread(ctx, announcements));
		}
		const youBlocked = await blockedByThem(ctx, membership);
		return {
			...(await headerOf(ctx, membership)),
			composer: await composerOf(ctx, membership, serverNow()),
			...((await talkedBeforeFlip(ctx, membership.conversation._id)) && {
				historyBeforeFlip: true,
			}),
			role: membership.member.role,
			theirReadOrdinal: await (await receiptsFor(ctx, profile._id))(membership),
			...(youBlocked
				? { youBlocked: true }
				: { xolacerProfileId: await xolacerFor(ctx, membership) }),
		};
	},
	returns: v.union(v.null(), threadValidator),
});

/**
 * These items as the member gets them, with what each quotes, the reactions on it, and their own
 * edit of it that nobody else has.
 */
async function viewsOf(
	ctx: QueryCtx,
	membership: Reading,
	page: Doc<"chat_items">[]
) {
	const { conversation, member } = membership;
	if (conversation.kind === "announcements") {
		return await Promise.all(
			page.map(async (item) =>
				itemView(item, member.profileId, {
					counts: await countsFor(ctx, item._id, member.profileId),
				})
			)
		);
	}
	const edits = await openEditsBy(ctx, membership);
	return await Promise.all(
		page.map(async (item) =>
			itemView(item, member.profileId, {
				edit: edits.get(item._id),
				quoted: await quotedIn(ctx, membership, item),
				reactions: await reactionsOn(ctx, item),
			})
		)
	);
}

/** The timeline, newest first. */
export const items = query({
	args: {
		conversationId: v.id("chat_conversations"),
		paginationOpts: paginationOptsValidator,
	},
	handler: async (ctx, { conversationId, paginationOpts }) => {
		const membership = await requireReading(ctx, conversationId);
		if (!membership) {
			return NO_PAGE;
		}
		const result = await pageFor(ctx, membership, paginationOpts);
		return { ...result, page: await viewsOf(ctx, membership, result.page) };
	},
	returns: paginationResultValidator(itemViewValidator),
});

/**
 * The part of the timeline around one item, newest first, to go to an original that isn't loaded.
 * Null for one that isn't there and for one they can't be shown alike.
 */
export const around = query({
	args: {
		conversationId: v.id("chat_conversations"),
		itemId: v.id("chat_items"),
	},
	handler: async (ctx, { conversationId, itemId }) => {
		const membership = await requireReading(ctx, conversationId);
		const item = membership && (await itemFor(ctx, membership, itemId));
		if (!item) {
			return null;
		}
		const found = await pageAround(ctx, membership, item);
		return { ...found, page: await viewsOf(ctx, membership, found.page) };
	},
	returns: v.union(
		v.null(),
		v.object({
			hasNewer: v.boolean(),
			hasOlder: v.boolean(),
			page: v.array(itemViewValidator),
		})
	),
});

/** The person has read one of their chats up to this item, and what follows from that. */
export async function readThrough(
	ctx: MutationCtx,
	membership: Membership,
	{
		queued,
		throughItemId,
	}: { queued: boolean; throughItemId: Id<"chat_items"> }
): Promise<void> {
	const { conversationId, profileId } = membership.member;
	const isFurther = await markReadThrough(ctx, membership, {
		queued,
		receiptsSince: await receiptsSince(ctx, membership, queued),
		throughItemId,
	});
	// Also when it took them no further: a chat picked back up has no place of its own.
	await maySoundAgain(ctx, conversationId, profileId, throughItemId);
	if (isFurther) {
		await tellOtherPhones(ctx, profileId);
	}
}

/**
 * The caller has seen the timeline up to this item. Read receipts tell the other person.
 * `queued`: it waited on the phone, so what the settings are now says nothing of then, and what
 * they have done since stands.
 */
export const markRead = mutation({
	args: {
		/** Who read it, by the phone (`requireMembership`). */
		clerkUserId: v.optional(v.string()),
		conversationId: v.id("chat_conversations"),
		queued: v.optional(v.boolean()),
		throughItemId: v.id("chat_items"),
	},
	handler: async (
		ctx,
		{ clerkUserId, conversationId, queued = false, throughItemId }
	) => {
		const { profile } = await requireChat(ctx, clerkUserId);
		const membership = await membershipOf(ctx, conversationId, profile._id);
		if (!membership) {
			const announcements = await announcementsReadBy(
				ctx,
				conversationId,
				profile._id
			);
			if (!announcements) {
				throw chatNotFound();
			}
			if (await markAnnouncementsRead(ctx, announcements, throughItemId)) {
				await tellOtherPhones(ctx, profile._id);
			}
			return null;
		}
		await readThrough(ctx, membership, { queued, throughItemId });
		return null;
	},
	returns: v.null(),
});

/** Shows the chat as unread in the caller's own list, until they next read it. */
export const markUnread = mutation({
	args: {
		/** Who asks, by the phone (`requireMembership`). */
		clerkUserId: v.optional(v.string()),
		conversationId: v.id("chat_conversations"),
	},
	handler: async (ctx, { clerkUserId, conversationId }) => {
		const { membership } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		await markUnreadFor(ctx, membership);
		return null;
	},
	returns: v.null(),
});
