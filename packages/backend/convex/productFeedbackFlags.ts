import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalAction, mutation } from "./_generated/server";
import { flagStreamUser } from "./integrations/stream";
import { requireAuth } from "./lib/auth";
import { contextValidator } from "./productFeedback";

/**
 * Flag one message from a conversation the caller is in. Lighter than a
 * concern: no text, no budget. The subject is always the counterpart, derived
 * here rather than accepted from the client.
 */
export const flagMessage = mutation({
	args: {
		context: contextValidator,
		conversationId: v.id("xolacer_conversations"),
		messageId: v.string(),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const conversation = await ctx.db.get(
			"xolacer_conversations",
			args.conversationId
		);
		if (!conversation) {
			throw new Error("Conversation not found");
		}
		let subjectProfileId: Id<"emotional_profiles">;
		if (conversation.userProfileId === profile._id) {
			subjectProfileId = conversation.xolacerProfileId;
		} else if (conversation.xolacerProfileId === profile._id) {
			subjectProfileId = conversation.userProfileId;
		} else {
			throw new Error("Conversation does not belong to this user");
		}

		await ctx.db.insert("product_feedback", {
			context: args.context,
			conversationId: args.conversationId,
			createdAt: Date.now(),
			emotionalProfileId: profile._id,
			kind: "flag",
			messageId: args.messageId,
			status: "new",
			subjectProfileId,
			text: "",
		});
		return null;
	},
	returns: v.null(),
});

export const flagSubjectOnStream = internalAction({
	args: {
		reporterProfileId: v.id("emotional_profiles"),
		subjectProfileId: v.id("emotional_profiles"),
	},
	handler: async (_ctx, args) => {
		try {
			await flagStreamUser(args.subjectProfileId, args.reporterProfileId);
		} catch (error) {
			console.warn("[concern] Stream flagUser failed", error);
		}
		return null;
	},
	returns: v.null(),
});
