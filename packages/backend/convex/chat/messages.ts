import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation } from "../_generated/server";
import { ERROR_CODES } from "../lib/shared";
import {
	messageSentAs,
	releaseMessage,
	textOf,
	writeMessage,
} from "./core/timeline";
import { countSend, requireShape, requireShortKey } from "./limits";
import { requireMembership } from "./live";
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
 * is released at once: the check before delivery (ADR 0017) takes that place in #1298.
 */
export const send = mutation({
	args: {
		clientId: v.string(),
		conversationId: v.id("chat_conversations"),
		quoteOf: v.optional(v.id("chat_items")),
		text: v.string(),
	},
	handler: async (ctx, { clientId, conversationId, quoteOf, text }) => {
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
		const itemId = await writeMessage(ctx, { ...key, now, quoteOf, text });
		return receiptOf(await releaseMessage(ctx, itemId, now));
	},
	returns: v.object({
		itemId: v.id("chat_items"),
		seq: v.number(),
		state: itemStateValidator,
	}),
});
