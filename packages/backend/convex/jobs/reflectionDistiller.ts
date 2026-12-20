import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { distillerCache } from "../ai/cached";
import { buildDistillerPrompt } from "../ai/prompts/distiller";

export const distill = internalAction({
	args: {
		granularLabel: v.optional(v.string()),
		intensity: v.number(),
		mirrorText: v.string(),
		primaryEmotion: v.string(),
		rawText: v.string(),
		sessionId: v.id("sessions"),
		thematicTags: v.array(v.string()),
		userLanguageTags: v.array(v.string()),
	},
	handler: async (ctx, args) => {
		const kept: boolean | null = await ctx.runQuery(
			internal.sessions.getSessionKept,
			{
				sessionId: args.sessionId,
			}
		);
		if (kept !== true) {
			return;
		}

		try {
			const prompt = buildDistillerPrompt({
				granularLabel: args.granularLabel,
				intensity: args.intensity,
				mirrorText: args.mirrorText,
				primaryEmotion: args.primaryEmotion,
				rawInput: args.rawText,
				thematicTags: args.thematicTags,
				userLanguageTags: args.userLanguageTags,
			});

			const result = await distillerCache.fetch(ctx, {
				systemPrompt: prompt.system,
				userPrompt: prompt.user,
			});

			if (!result || result === "NULL") {
				return;
			}

			await ctx.runMutation(internal.sessions.storeDistilledText, {
				distilledText: result,
				sessionId: args.sessionId,
			});
		} catch (error) {
			console.error("Distillation failed:", error);
		}
	},
});
