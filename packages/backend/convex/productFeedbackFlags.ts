import { v } from "convex/values";
import { internalAction, mutation } from "./_generated/server";
import { flagStreamUser } from "./integrations/stream";
import { requireAuth } from "./lib/auth";
import { streamGone } from "./lib/oldChat";
import { contextValidator } from "./productFeedback";
import { hasBoth, otherIn, sideOf } from "./xolacers/read";

/**
 * Flag one message from a conversation the caller is in. Lighter than a
 * concern: no text, no budget. The subject is always the counterpart, derived
 * here rather than accepted from the client.
 */
// DEPRECATED(remove-after: app >= first version with Chat v1): only builds on Stream flag a message; reports take its place (#1315).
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
		if (!(conversation && hasBoth(conversation))) {
			throw new Error("Conversation not found");
		}
		if (!(await sideOf(ctx, conversation, profile._id))) {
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
			subjectProfileId: otherIn(conversation, profile._id),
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
		if (streamGone()) {
			return null;
		}
		try {
			await flagStreamUser(args.subjectProfileId, args.reporterProfileId);
		} catch (error) {
			console.warn("[concern] Stream flagUser failed", error);
		}
		return null;
	},
	returns: v.null(),
});
