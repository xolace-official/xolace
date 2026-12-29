import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { hasBlocked } from "../chat/core/blocks";
import { conversationIdIn, membershipOf } from "../chat/core/conversations";
import { flippedAt } from "../chat/core/cutover";
import { recentPrivateCard } from "../chat/core/privateCards";
import { lastMessageReleasedAt } from "../chat/core/timeline";
import { readerOf, requireChat } from "../chat/live";
import { canRate } from "../lib/conversationGating";
import { queryNowArg, serverNow } from "../lib/queryClock";
import { CRISIS_RESOURCES_KIND, ERROR_CODES } from "../lib/shared";
import {
	findRating,
	getXolacerProfileByProfileId,
	hasBoth,
	loadPairBlocked,
	rowOf,
} from "./read";
import { refusal } from "./standing";

/**
 * A seeker's rating of the Xolacer they talked to (`docs/plan/chat-v1.md` §6, §8.7). A Xolacer sees
 * their public score, and never what one person gave.
 */

type Row = Doc<"xolacer_conversations">;
type Rating = Doc<"conversation_ratings">;
type ProfileId = Id<"emotional_profiles">;

/** What of a rating the Xolacer's totals hold: null for one that was kept aside. */
export const countedIn = ({ countedRating, rating }: Rating) =>
	countedRating === undefined ? rating : countedRating;

/**
 * Writes the one rating a chat has, given or changed, and the public totals with it. One given
 * `aside`, after the Xolacer blocked the seeker, is for staff alone: the totals keep what they had,
 * and no later rating of that chat reaches them.
 */
export async function keepRating(
	ctx: MutationCtx,
	chat: Row,
	{ aside = false, rating }: { aside?: boolean; rating: number }
): Promise<void> {
	const now = Date.now();
	const existing = await findRating(ctx, chat._id);
	if (existing?.rating === rating) {
		return;
	}
	const xolacer = await getXolacerProfileByProfileId(
		ctx,
		chat.xolacerProfileId
	);
	const had = existing && countedIn(existing);
	const isAside =
		aside || existing?.countedRating !== undefined || xolacer === null;
	const written = {
		rating,
		updatedAt: now,
		...(isAside && { countedRating: had }),
	};
	if (existing) {
		await ctx.db.patch("conversation_ratings", existing._id, written);
	} else {
		await ctx.db.insert("conversation_ratings", {
			...written,
			conversationId: chat._id,
			createdAt: now,
			raterProfileId: chat.userProfileId,
			xolacerProfileId: chat.xolacerProfileId,
		});
	}
	if (!isAside) {
		await ctx.db.patch("xolacer_profiles", xolacer._id, {
			ratingCount: (xolacer.ratingCount ?? 0) + (existing ? 0 : 1),
			ratingSum: (xolacer.ratingSum ?? 0) - (had ?? 0) + rating,
			updatedAt: now,
		});
	}
}

/**
 * The chat this person can rate, by the rule old builds go by too (`canRate`), over what was said on
 * Stream and here together. Null when they can't, whatever the reason. A seeker the Xolacer blocked
 * can, as after an end, and their rating is kept `aside`: nothing they are told may differ.
 */
async function rateable(
	ctx: QueryCtx,
	profileId: ProfileId,
	conversationId: Id<"chat_conversations">
) {
	const membership = await membershipOf(ctx, conversationId, profileId);
	const row = membership && (await rowOf(ctx, conversationId));
	if (!(membership && row && hasBoth(row)) || row.userProfileId !== profileId) {
		return null;
	}
	const { userProfileId: seeker, xolacerProfileId: xolacer } = row;
	const aside = await hasBlocked(ctx, xolacer, seeker);
	if (
		(await hasBlocked(ctx, seeker, xolacer)) ||
		// Nobody recorded who made this one, so it may have been the seeker.
		(!aside && (await loadPairBlocked(ctx, seeker, xolacer)))
	) {
		return null;
	}
	const { conversation } = membership;
	const talked = {
		acceptedAt: row.acceptedAt,
		closedReason: undefined,
		lastMessageAt: Math.max(
			row.lastMessageAt ?? 0,
			(await lastMessageReleasedAt(ctx, conversation)) ?? 0
		),
		// Each message let through takes an ordinal: a held or a blocked one never does.
		messageCount: (row.messageCount ?? 0) + conversation.lastOrdinal,
	};
	return canRate(talked, "user") ? { aside, conversation, row } : null;
}

/** How long after a crisis card in the chat the sheet keeps from rising by itself. */
const CALM_MS = 24 * 60 * 60 * 1000;

/** The seeker was given one within that time. */
const cardCameTo = async (
	ctx: QueryCtx,
	{ conversationId, userProfileId }: Row
) =>
	conversationId !== undefined &&
	(await recentPrivateCard(ctx, {
		conversationId,
		kind: CRISIS_RESOURCES_KIND,
		profileId: userProfileId,
		since: serverNow() - CALM_MS,
	})) !== null;

/**
 * Whether the sheet rises by itself, where no crisis card came lately: once for a chat, on
 * whichever phone.
 */
async function risesNow(
	ctx: QueryCtx,
	{ conversation, row }: NonNullable<Awaited<ReturnType<typeof rateable>>>
): Promise<boolean> {
	if (row.ratingAskedAt !== undefined || conversation.status === "open") {
		return false;
	}
	// Nothing comes after a rest or an end, so the last item is when.
	const stoppedAt = conversation.lastItemAt;
	return stoppedAt >= ((await flippedAt(ctx)) ?? Number.POSITIVE_INFINITY);
}

/**
 * The caller's rating of a chat. Null when they can't rate it, its Xolacer among them. By the
 * server's clock: `now` only runs it again.
 */
export const mine = query({
	args: {
		/** A string: it can come from a link. */
		conversationId: v.string(),
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return null;
		}
		const { profile } = caller;
		const conversationId = conversationIdIn(ctx, args.conversationId);
		const chat =
			conversationId && (await rateable(ctx, profile._id, conversationId));
		if (!chat) {
			return null;
		}
		const given = await findRating(ctx, chat.row._id);
		const cardCame = await cardCameTo(ctx, chat.row);
		return {
			cardCame,
			rating: given?.rating,
			rises: !(given || cardCame) && (await risesNow(ctx, chat)),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			/**
			 * A crisis card came to them here lately. One can come late, for a message sent before its
			 * check was done: a sheet that had risen by itself is in its way then.
			 */
			cardCame: v.boolean(),
			/** What they gave. */
			rating: v.optional(v.number()),
			/** The rating sheet should rise by itself now (`asked`). */
			rises: v.boolean(),
		})
	),
});

const chatArgs = {
	/** Who the phone did it as (`requireChat`). */
	clerkUserId: v.optional(v.string()),
	conversationId: v.id("chat_conversations"),
};
const rateArgs = { ...chatArgs, rating: v.number() };

/** The seeker rates the Xolacer, or changes the rating they gave. */
export const rate = internalMutation({
	args: rateArgs,
	handler: async (ctx, { clerkUserId, conversationId, rating }) => {
		const { profile } = await requireChat(ctx, clerkUserId);
		if (!(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
			throw new Error("A rating is a whole number from 1 to 5");
		}
		const chat = await rateable(ctx, profile._id, conversationId);
		if (!chat) {
			throw refusal(
				ERROR_CODES.chatNotRateable,
				"You can't rate this chat now"
			);
		}
		await keepRating(ctx, chat.row, { aside: chat.aside, rating });
		return null;
	},
	returns: v.null(),
});

/** `rate` now or never, as `requestNow` is: a phone sends a mutation again once it is back online. */
export const rateNow = action({
	args: rateArgs,
	handler: async (ctx, args): Promise<null> =>
		await ctx.runMutation(internal.xolacers.ratings.rate, args),
	returns: v.null(),
});

/** The sheet has risen for the seeker, who may rate or not. It doesn't rise again for this chat. */
export const asked = mutation({
	args: chatArgs,
	handler: async (ctx, { clerkUserId, conversationId }) => {
		const { profile } = await requireChat(ctx, clerkUserId);
		const chat = await rateable(ctx, profile._id, conversationId);
		if (chat && chat.row.ratingAskedAt === undefined) {
			await ctx.db.patch("xolacer_conversations", chat.row._id, {
				ratingAskedAt: Date.now(),
			});
		}
		return null;
	},
	returns: v.null(),
});
