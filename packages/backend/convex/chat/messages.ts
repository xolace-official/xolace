import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation } from "../_generated/server";
import { ERROR_CODES } from "../lib/shared";
import { dismissBlocked } from "./core/delivery";
import { messageSentAs, textOf, writeMessage } from "./core/timeline";
import { stopTyping } from "./core/typing";
import { countSend, requireShape, requireShortKey } from "./limits";
import { requireMembership } from "./live";
import { startCheck } from "./moderation/check";
import { requireCanSend } from "./policy";
import { itemStateValidator } from "./validators";

const receiptOf = ({ _id, seq, state }: Doc<"chat_items">) => ({
	itemId: _id,
	seq,
	state,
});

/**
 * Sends a message, checked in plan §3.1's order: who may send, a retry, how fast, then
 * what it says. A refusal is a `ConvexError` with a code from `ERROR_CODES`. The message
 * is its author's only until the check before delivery lets it through (ADR 0017).
 */
export const send = mutation({
	args: {
		clientId: v.string(),
		conversationId: v.id("chat_conversations"),
		quoteOf: v.optional(v.id("chat_items")),
		/** The sender's blocked message this one is an edit of: it goes away. */
		replaces: v.optional(v.id("chat_items")),
		text: v.string(),
	},
	handler: async (
		ctx,
		{ clientId, conversationId, quoteOf, replaces, text }
	) => {
		requireShortKey(clientId);
		const { membership, profile } = await requireMembership(
			ctx,
			conversationId
		);
		const now = Date.now();
		await requireCanSend(ctx, membership, now);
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
		await countSend(ctx, key);
		await requireShape(ctx, membership, { quoteOf, text });
		const item = await writeMessage(ctx, { ...key, now, quoteOf, text });
		await stopTyping(ctx, membership.member);
		if (replaces) {
			await dismissBlocked(ctx, { ...key, itemId: replaces, now });
		}
		await startCheck(ctx, item._id);
		return receiptOf(item);
	},
	returns: v.object({
		itemId: v.id("chat_items"),
		seq: v.number(),
		state: itemStateValidator,
	}),
});
