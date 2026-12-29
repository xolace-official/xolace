import { ConvexError, type ObjectType, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx, mutation } from "../_generated/server";
import { ERROR_CODES } from "../lib/shared";
import { announcementsReadBy } from "./core/announcements";
import { type Membership, membershipOf } from "./core/conversations";
import { blockedBy } from "./core/delivery";
import { dropEditOf, writeEdit } from "./core/edits";
import { quotedIn } from "./core/quotes";
import { reactAs, reactableFor } from "./core/reactions";
import { deleteMessage, ownMessage } from "./core/removal";
import { messageSentAs, textOf, writeMessage } from "./core/timeline";
import {
	countReaction,
	countSend,
	requireInTime,
	requireOneEmoji,
	requireShape,
	requireShortKey,
} from "./limits";
import {
	chatNotFound,
	messageUnavailable,
	requireChat,
	requireMembership,
} from "./live";
import { startCheck } from "./moderation/check";
import { requireCanSend, requireNoSanction } from "./policy";
import { reactToAnnouncement } from "./reactionTotals";
import { itemStateValidator } from "./validators";

/** Without its `seq`, which would skip where the other person's message was blocked. */
const receiptOf = ({ _id, createdAt, state }: Doc<"chat_items">) => ({
	createdAt,
	itemId: _id,
	state,
});

/** What someone sends, and what goes with it. */
const sendFields = {
	clientId: v.string(),
	/** What it is a reply to. An edit is a reply to what the blocked message was, without it. */
	quoteOf: v.optional(v.id("chat_items")),
	/** The sender's blocked message this one is an edit of: it goes away. */
	replaces: v.optional(v.id("chat_items")),
	text: v.string(),
};

/** Whether it was sent with these words. Edited or removed since, it no longer says so. */
export const wasSentAs = (sent: Doc<"chat_items">, text: string) =>
	Boolean(sent.editedAt || sent.deletedAt || sent.hidden) ||
	textOf(sent) === text;

/**
 * Sends a message, checked in plan §3.1's order: a retry, who may send, how fast, then what
 * it says. A retry comes first so a phone that lost the answer never calls a message it sent
 * "not sent". A refusal is a `ConvexError` with a code from `ERROR_CODES`. The message is its
 * author's only until the check before delivery lets it through (ADR 0017).
 */
export async function sendAs(
	ctx: MutationCtx,
	membership: Membership,
	{ clientId, quoteOf, replaces, text }: ObjectType<typeof sendFields>
) {
	requireShortKey(clientId);
	const { conversationId, profileId } = membership.member;
	const key = { authorProfileId: profileId, clientId, conversationId };
	const sent = await messageSentAs(ctx, key);
	if (sent) {
		if (!wasSentAs(sent, text)) {
			throw new ConvexError({
				code: ERROR_CODES.chatIdempotencyConflict,
				message: "Another message was already sent with this key",
			});
		}
		return receiptOf(sent);
	}
	const now = Date.now();
	await requireCanSend(ctx, membership, now);
	await countSend(ctx, key);
	await requireShape(ctx, membership, { quoteOf, text });
	const replaced =
		replaces && (await blockedBy(ctx, { ...key, itemId: replaces }));
	// One whose original has gone since they wrote it goes without it.
	const kept = replaced && (await quotedIn(ctx, membership, replaced));
	const item = await writeMessage(ctx, {
		...key,
		now,
		quoteOf: quoteOf ?? kept?._id,
		text,
	});
	if (replaced) {
		await deleteMessage(ctx, replaced, now);
	}
	await startCheck(ctx, { itemId: item._id });
	return receiptOf(item);
}

/** `sendAs`, for whoever is signed in. */
export const send = mutation({
	args: {
		...sendFields,
		/** Who wrote it, by the phone (`requireMembership`). */
		clerkUserId: v.optional(v.string()),
		conversationId: v.id("chat_conversations"),
	},
	handler: async (ctx, { clerkUserId, conversationId, ...message }) => {
		const { membership } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		return await sendAs(ctx, membership, message);
	},
	returns: v.object({
		createdAt: v.number(),
		itemId: v.id("chat_items"),
		state: itemStateValidator,
	}),
});

const onOwnMessage = {
	/** Who asks, by the phone (`requireMembership`). */
	clerkUserId: v.optional(v.string()),
	conversationId: v.id("chat_conversations"),
	itemId: v.id("chat_items"),
};

/**
 * Changes what one of the caller's own messages says, for 15 minutes after the others got it. It
 * is checked like a send, and counted like one: until it is let through the others see the old
 * words, and are told nothing. The last one asked for wins, whichever phone it is from.
 */
export const edit = mutation({
	args: { ...onOwnMessage, text: v.string() },
	handler: async (ctx, { clerkUserId, conversationId, itemId, text }) => {
		const { membership, profile } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		const item = await ownMessage(ctx, membership, itemId);
		if (item?.state !== "released" || item.deletedAt || item.hidden) {
			throw messageUnavailable();
		}
		if (text === textOf(item)) {
			// Back to what the others have already: nothing to check, or to call "Edited".
			await dropEditOf(ctx, itemId);
			return null;
		}
		const now = Date.now();
		await requireCanSend(ctx, membership, now);
		requireInTime(item, now);
		await countSend(ctx, { authorProfileId: profile._id, conversationId });
		await requireShape(ctx, membership, { text });
		const editId = await writeEdit(ctx, item, { now, text });
		await startCheck(ctx, { editId, itemId });
		return null;
	},
	returns: v.null(),
});

/**
 * Gives up the caller's edit that was held or blocked. The message says what the others have. Does
 * nothing once another edit has taken its place, as from the caller's other phone.
 */
export const dropEdit = mutation({
	args: { ...onOwnMessage, editId: v.id("chat_edits") },
	handler: async (ctx, { clerkUserId, conversationId, editId, itemId }) => {
		const { membership } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		if (await ownMessage(ctx, membership, itemId)) {
			await dropEditOf(ctx, itemId, editId);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Deletes one of the caller's own messages for everyone, at any time. Whoever can't send here can
 * still do this: it says nothing new to anyone, and only takes back what they said.
 */
export const remove = mutation({
	args: onOwnMessage,
	handler: async (ctx, { clerkUserId, conversationId, itemId }) => {
		const { membership } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId,
			{ banned: true }
		);
		const item = await ownMessage(ctx, membership, itemId);
		if (!item) {
			throw messageUnavailable();
		}
		await deleteMessage(ctx, item, Date.now());
		return null;
	},
	returns: v.null(),
});

/**
 * Puts the caller's one reaction on a message, in place of the last, or takes it off with null.
 * Whoever can't send here can't react either, nor take one back: both reach the other person.
 */
export const react = mutation({
	args: {
		/** Who reacted, by the phone (`requireMembership`). */
		clerkUserId: v.optional(v.string()),
		conversationId: v.id("chat_conversations"),
		emoji: v.union(v.string(), v.null()),
		itemId: v.id("chat_items"),
	},
	handler: async (ctx, { clerkUserId, conversationId, emoji, itemId }) => {
		const { profile } = await requireChat(ctx, clerkUserId);
		const membership = await membershipOf(ctx, conversationId, profile._id);
		const reading =
			membership ??
			(await announcementsReadBy(ctx, conversationId, profile._id));
		if (!reading) {
			throw chatNotFound();
		}
		const now = Date.now();
		if (membership) {
			await requireCanSend(ctx, membership, now);
		} else {
			await requireNoSanction(ctx, profile._id, now);
		}
		await countReaction(ctx, profile._id);
		if (emoji !== null) {
			requireOneEmoji(emoji);
		}
		const item = await reactableFor(ctx, reading, itemId);
		if (!item) {
			throw messageUnavailable();
		}
		if (membership) {
			await reactAs(ctx, membership, item, { emoji, now });
		} else {
			await reactToAnnouncement(ctx, reading, item, { emoji, now });
		}
		return null;
	},
	returns: v.null(),
});
