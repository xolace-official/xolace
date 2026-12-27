import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation } from "../_generated/server";
import { ERROR_CODES } from "../lib/shared";
import { blockedBy, dismissBlocked } from "./core/delivery";
import { quotedIn } from "./core/quotes";
import { reactAs, reactableFor } from "./core/reactions";
import { messageSentAs, textOf, writeMessage } from "./core/timeline";
import {
	countReaction,
	countSend,
	requireOneEmoji,
	requireShape,
	requireShortKey,
} from "./limits";
import { requireMembership } from "./live";
import { startCheck } from "./moderation/check";
import { requireCanSend } from "./policy";
import { itemStateValidator } from "./validators";

/** Without its `seq`, which would skip where the other person's message was blocked. */
const receiptOf = ({ _id, createdAt, state }: Doc<"chat_items">) => ({
	createdAt,
	itemId: _id,
	state,
});

/**
 * Sends a message, checked in plan §3.1's order: a retry, who may send, how fast, then what
 * it says. A retry comes first so a phone that lost the answer never calls a message it sent
 * "not sent". A refusal is a `ConvexError` with a code from `ERROR_CODES`. The message is its
 * author's only until the check before delivery lets it through (ADR 0017).
 */
export const send = mutation({
	args: {
		/** Who wrote it, by the phone (`requireMembership`). */
		clerkUserId: v.optional(v.string()),
		clientId: v.string(),
		conversationId: v.id("chat_conversations"),
		/** What it is a reply to. An edit is a reply to what the blocked message was, without it. */
		quoteOf: v.optional(v.id("chat_items")),
		/** The sender's blocked message this one is an edit of: it goes away. */
		replaces: v.optional(v.id("chat_items")),
		text: v.string(),
	},
	handler: async (
		ctx,
		{ clerkUserId, clientId, conversationId, quoteOf, replaces, text }
	) => {
		requireShortKey(clientId);
		const { membership, profile } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		const key = { authorProfileId: profile._id, clientId, conversationId };
		const sent = await messageSentAs(ctx, key);
		if (sent) {
			if (textOf(sent) !== text) {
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
			await dismissBlocked(ctx, replaced, now);
		}
		await startCheck(ctx, item._id);
		return receiptOf(item);
	},
	returns: v.object({
		createdAt: v.number(),
		itemId: v.id("chat_items"),
		state: itemStateValidator,
	}),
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
		const { membership, profile } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		const now = Date.now();
		await requireCanSend(ctx, membership, now);
		await countReaction(ctx, profile._id);
		if (emoji !== null) {
			requireOneEmoji(emoji);
		}
		const item = await reactableFor(ctx, membership, itemId);
		if (!item) {
			throw new ConvexError({
				code: ERROR_CODES.chatMessageUnavailable,
				message: "This message isn't available.",
			});
		}
		await reactAs(ctx, membership, item, { emoji, now });
		return null;
	},
	returns: v.null(),
});
