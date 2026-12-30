import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { pushAnnouncement } from "../chat/announcementPush";
import {
	deleteAnnouncement,
	earlierVersionsOf,
	editAnnouncement,
	versionOf,
} from "../chat/core/announcementActs";
import {
	addAnnouncement,
	announcementBy,
	announcementSentAs,
	announcementsPage,
} from "../chat/core/announcements";
import { countsOf } from "../chat/core/reactionTotals";
import { textOf } from "../chat/core/timeline";
import { requireShortKey } from "../chat/limits";
import { chatLive } from "../chat/live";
import { clearReactionsTo } from "../chat/reactionTotals";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { queryNowArg, serverNow } from "../lib/queryClock";
import { ERROR_CODES } from "../lib/shared";
import {
	isSame,
	linksIn,
	linkValidator,
	refuse,
	requireAnnouncement,
	wordsArgs,
} from "./announcementWords";

/** What staff announce to everyone, in the one conversation nobody else writes in. */

const announcementValidator = v.object({
	/** The Clerk id of the staff member, whom no camper is told of. */
	by: v.optional(v.string()),
	/** The last edit, and who made it. */
	edited: v.optional(v.object({ at: v.number(), by: v.optional(v.string()) })),
	itemId: v.id("chat_items"),
	links: v.array(linkValidator),
	publishedAt: v.number(),
	/** How many reacted with each emoji, the most used first. Never who. */
	reactions: v.array(v.object({ count: v.number(), emoji: v.string() })),
	text: v.string(),
	title: v.optional(v.string()),
	/** Which words these are, for an edit to say what it was written over. */
	version: v.number(),
});

const announcementView = async (
	ctx: QueryCtx,
	item: Doc<"chat_items">
): Promise<Infer<typeof announcementValidator>> => ({
	by: item.author.kind === "xolace" ? item.author.staffClerkUserId : undefined,
	edited:
		item.editedAt === undefined
			? undefined
			: { at: item.editedAt, by: item.editedBy },
	itemId: item._id,
	links: linksIn(item),
	publishedAt: item.createdAt,
	reactions: await countsOf(ctx, item._id),
	text: textOf(item),
	title: item.title,
	version: versionOf(item),
});

/** The newest first, with who wrote each. Nobody counts who read one. */
export const list = adminQuery({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		const result = await announcementsPage(ctx, paginationOpts);
		return {
			...result,
			page: await Promise.all(
				result.page.map((item) => announcementView(ctx, item))
			),
		};
	},
	returns: paginationResultValidator(announcementValidator),
});

/**
 * One, with what it said before each edit, the newest first. Null once it is deleted, and for an
 * address that is none.
 */
export const get = adminQuery({
	args: {
		itemId: v.string(),
		/** Only has it run again. */
		now: queryNowArg,
	},
	handler: async (ctx, { itemId }) => {
		const item = await announcementBy(ctx, itemId);
		if (!item || item.deletedAt !== undefined) {
			return null;
		}
		const now = serverNow();
		const held = (await earlierVersionsOf(ctx, item._id)).filter(
			({ purgeAfter }) => purgeAfter > now
		);
		return {
			...(await announcementView(ctx, item)),
			earlier: held.map(({ parts, removedAt, staff, title }) => ({
				at: staff?.at ?? item.createdAt,
				by: staff?.clerkUserId,
				links: linksIn({ parts }),
				replacedAt: removedAt,
				text: textOf({ parts }),
				title,
			})),
		};
	},
	returns: v.union(
		v.null(),
		announcementValidator.extend({
			earlier: v.array(
				v.object({
					at: v.number(),
					by: v.optional(v.string()),
					links: v.array(linkValidator),
					replacedAt: v.number(),
					text: v.string(),
					title: v.optional(v.string()),
				})
			),
		})
	),
});

/** Never a word of what it says or said. */
const logAct = (
	ctx: MutationCtx & { identity: { subject: string } },
	action:
		| "announcement_deleted"
		| "announcement_edited"
		| "announcement_published",
	announcementId: Id<"chat_items">,
	at: number
) =>
	ctx.db.insert("admin_audit_log", {
		action,
		adminClerkUserId: ctx.identity.subject,
		announcementId,
		at,
	});

/**
 * Announces it to everyone at once. Staff write it, so nothing checks it first (ADR 0017 is for
 * what campers write). Sent again under the same key, as by a double click, it is there once.
 */
export const publish = adminMutation({
	args: {
		clientId: v.string(),
		/** Whether phones are told of it too. A staff page from before this says nothing: they aren't. */
		push: v.optional(v.boolean()),
		...wordsArgs,
	},
	handler: async (ctx, { clientId, push, ...words }) => {
		requireShortKey(clientId);
		const said = requireAnnouncement(words);
		const sent = await announcementSentAs(ctx, clientId);
		if (sent) {
			if (!isSame(sent, said)) {
				throw refuse(
					ERROR_CODES.chatIdempotencyConflict,
					"Something else was already published with this key."
				);
			}
			return { itemId: sent._id };
		}
		const now = Date.now();
		const itemId = await addAnnouncement(ctx, {
			...said,
			clientId,
			now,
			staffClerkUserId: ctx.identity.subject,
		});
		await logAct(ctx, "announcement_published", itemId, now);
		if (push) {
			await pushAnnouncement(ctx, itemId);
		}
		return { itemId };
	},
	returns: v.object({ itemId: v.id("chat_items") }),
});

/** Whether one published now can be told to phones: not while Chat v1 is off. */
export const canPush = adminQuery({
	args: {},
	handler: async () => chatLive(),
	returns: v.boolean(),
});

async function requireAnnounced(ctx: QueryCtx, itemId: string) {
	const item = await announcementBy(ctx, itemId);
	if (!item) {
		throw refuse("announcement_not_found", "This is no announcement.");
	}
	return item;
}

/**
 * Changes what one says, for everyone, and tells nobody. `expectedVersion`: the words it was
 * written over. Refused when someone changed those meanwhile, unless to these very words, so the
 * same edit sent twice is made once.
 */
export const edit = adminMutation({
	args: {
		expectedVersion: v.number(),
		itemId: v.string(),
		...wordsArgs,
	},
	handler: async (ctx, { expectedVersion, itemId, ...words }) => {
		const said = requireAnnouncement(words);
		const item = await requireAnnounced(ctx, itemId);
		if (item.deletedAt !== undefined) {
			throw refuse(ERROR_CODES.announcementDeleted, "This was deleted.");
		}
		if (isSame(item, said)) {
			return null;
		}
		if (versionOf(item) !== expectedVersion) {
			throw refuse(
				ERROR_CODES.announcementChanged,
				"Someone else changed this."
			);
		}
		const now = Date.now();
		await editAnnouncement(ctx, item, {
			...said,
			now,
			staffClerkUserId: ctx.identity.subject,
		});
		await logAct(ctx, "announcement_edited", item._id, now);
		return null;
	},
	returns: v.null(),
});

/** Takes one away from everyone, for good. Again is fine: it is gone either way. */
export const remove = adminMutation({
	args: { itemId: v.string() },
	handler: async (ctx, { itemId }) => {
		const item = await requireAnnounced(ctx, itemId);
		if (item.deletedAt !== undefined) {
			return null;
		}
		const now = Date.now();
		await deleteAnnouncement(ctx, item, now);
		await clearReactionsTo(ctx, item._id);
		await logAct(ctx, "announcement_deleted", item._id, now);
		return null;
	},
	returns: v.null(),
});
