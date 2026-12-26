import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { type Infer, v } from "convex/values";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { queryNowArg, serverNow } from "../lib/queryClock";
import { memberAvatar } from "../xolacers/read";
import {
	conversationIdIn,
	counterpartOf,
	type Membership,
	membershipOf,
	membershipsOf,
} from "./core/conversations";
import { lastItemFor, pageFor } from "./core/timeline";
import {
	markReadThrough,
	markUnreadFor,
	ownStateOf,
	unreadInAll,
} from "./core/unread";
import { chatLive, requireChat, requireMembership } from "./live";
import { composerOf, composerValidator } from "./policy";
import { receiptsFor, receiptsSince } from "./receipts";
import {
	conversationKindValidator,
	conversationStatusValidator,
} from "./validators";
import { itemView, itemViewValidator } from "./view";

const INBOX_LIMIT = 200;

const counterpartValidator = v.object({
	avatarUrl: v.optional(v.string()),
	nameShown: v.string(),
});

async function counterpartView(
	ctx: QueryCtx,
	membership: Membership
): Promise<Infer<typeof counterpartValidator> | null> {
	const counterpart = await counterpartOf(ctx, membership);
	return (
		counterpart && {
			avatarUrl: await memberAvatar(ctx, counterpart),
			nameShown: counterpart.nameShown,
		}
	);
}

export const status = query({
	args: {},
	handler: () => ({ live: chatLive() }),
	returns: v.object({ live: v.boolean() }),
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
	/** They marked it unread, or it ended before they read it: shown as unread, with no count. */
	markedUnread: v.boolean(),
	/**
	 * They muted it, until then or, without `until`, until they turn it back on. It is still here
	 * once that has passed: the phone compares it with its own clock, which a query can't read.
	 */
	mute: v.optional(v.object({ until: v.optional(v.number()) })),
	/** Released messages from others that the caller hasn't read. 100 stands for that or more. */
	unread: v.number(),
});

async function headerOf(ctx: QueryCtx, membership: Membership) {
	const { conversation } = membership;
	return {
		conversationId: conversation._id,
		counterpart: await counterpartView(ctx, membership),
		kind: conversation.kind,
		revision: conversation.revision,
		status: conversation.status,
	};
}

/** Connect's rows, the latest first. */
export const inbox = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireChat(ctx);
		const theirReadOrdinal = await receiptsFor(ctx, profile._id);
		const rows: Infer<typeof inboxRowValidator>[] = [];
		for (const membership of await membershipsOf(
			ctx,
			profile._id,
			INBOX_LIMIT
		)) {
			const lastItem = await lastItemFor(ctx, membership);
			const own =
				lastItem?.type === "message" &&
				lastItem.authorProfileId === profile._id;
			rows.push({
				...(await headerOf(ctx, membership)),
				...(await ownStateOf(ctx, membership)),
				lastItem: lastItem && itemView(lastItem, profile._id),
				lastItemAt: membership.conversation.lastItemAt,
				lastItemRead:
					own &&
					lastItem.ordinal !== undefined &&
					lastItem.ordinal <= ((await theirReadOrdinal(membership)) ?? 0),
			});
		}
		return rows;
	},
	returns: v.array(inboxRowValidator),
});

/**
 * The number for the app icon and Connect's tab. With `except`, the chat they are reading, it
 * is the one on that chat's back button.
 */
export const badge = query({
	args: { except: v.optional(v.id("chat_conversations")) },
	handler: async (ctx, { except }) => {
		const { profile } = await requireChat(ctx);
		return { unread: await unreadInAll(ctx, profile._id, except) };
	},
	returns: v.object({ unread: v.number() }),
});

/**
 * One conversation's header and composer. Null when it isn't the caller's to open.
 * Takes any string: a link or an old push can carry another table's id. `now` only
 * runs it again, so a restriction that has run out opens the composer.
 */
export const thread = query({
	args: { conversationId: v.string(), now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireChat(ctx);
		const conversationId = conversationIdIn(ctx, args.conversationId);
		const membership =
			conversationId && (await membershipOf(ctx, conversationId, profile._id));
		return (
			membership && {
				...(await headerOf(ctx, membership)),
				composer: await composerOf(ctx, membership, serverNow()),
				theirReadOrdinal: await (await receiptsFor(ctx, profile._id))(
					membership
				),
			}
		);
	},
	returns: v.union(
		v.null(),
		v.object({
			...headerFields,
			composer: composerValidator,
			/**
			 * The caller's own messages up to this `ordinal` were read. Absent when nothing was, and
			 * when either person has read receipts off: the app can't tell which.
			 */
			theirReadOrdinal: v.optional(v.number()),
		})
	),
});

/** The timeline, newest first. */
export const items = query({
	args: {
		conversationId: v.id("chat_conversations"),
		paginationOpts: paginationOptsValidator,
	},
	handler: async (ctx, { conversationId, paginationOpts }) => {
		const { membership, profile } = await requireMembership(
			ctx,
			conversationId
		);
		const result = await pageFor(ctx, membership, paginationOpts);
		return {
			...result,
			page: result.page.map((item) => itemView(item, profile._id)),
		};
	},
	returns: paginationResultValidator(itemViewValidator),
});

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
		const { membership } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		await markReadThrough(ctx, membership, {
			queued,
			receiptsSince: await receiptsSince(ctx, membership, queued),
			throughItemId,
		});
		return null;
	},
	returns: v.null(),
});

/** Shows the chat as unread in the caller's own list, until they next read it. */
export const markUnread = mutation({
	args: { conversationId: v.id("chat_conversations") },
	handler: async (ctx, { conversationId }) => {
		const { membership } = await requireMembership(ctx, conversationId);
		await markUnreadFor(ctx, membership);
		return null;
	},
	returns: v.null(),
});
