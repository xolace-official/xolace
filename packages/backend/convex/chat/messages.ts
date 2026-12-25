import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { releaseMessage, writeMessage } from "./core/timeline";
import { requireMembership } from "./live";
import { itemStateValidator } from "./validators";

/**
 * Sends a message. It is released at once: the check before delivery (ADR 0017)
 * takes the release's place in #1298. What `send` refuses, and answering a retried
 * `clientId` once, come in #1297.
 */
export const send = mutation({
	args: {
		clientId: v.string(),
		conversationId: v.id("chat_conversations"),
		text: v.string(),
	},
	handler: async (ctx, { clientId, conversationId, text }) => {
		const { profile } = await requireMembership(ctx, conversationId);
		const now = Date.now();
		const itemId = await writeMessage(ctx, {
			authorProfileId: profile._id,
			clientId,
			conversationId,
			now,
			text,
		});
		const { seq, state } = await releaseMessage(ctx, itemId, now);
		return { itemId, seq, state };
	},
	returns: v.object({
		itemId: v.id("chat_items"),
		seq: v.number(),
		state: itemStateValidator,
	}),
});
