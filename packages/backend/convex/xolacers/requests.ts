import { ConvexError, v } from "convex/values";
import { mutation } from "../_generated/server";
import { requireAdult } from "../age/gate";
import { requireChat } from "../chat/live";
import { ERROR_CODES } from "../lib/shared";
import { startConversation } from "./start";

/** A Xolacer says yes to a request, which opens the conversation. */
export const accept = mutation({
	args: { requestId: v.id("xolacer_conversations") },
	handler: async (ctx, { requestId }) => {
		const { profile, user } = await requireChat(ctx);
		const chat = await ctx.db.get("xolacer_conversations", requestId);
		const theirs = chat?.xolacerProfileId === profile._id;
		if (!(chat && theirs && chat.status === "requested")) {
			throw new ConvexError({
				code: ERROR_CODES.chatRequestGone,
				message: "This request can't be accepted",
			});
		}
		const now = Date.now();
		await requireAdult(ctx, { profile, user }, "allow", now);
		await ctx.db.patch("xolacer_conversations", chat._id, {
			acceptedAt: now,
			status: "open",
		});
		return await startConversation(ctx, chat, now);
	},
	returns: v.id("chat_conversations"),
});
