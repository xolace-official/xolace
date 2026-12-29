import { v } from "convex/values";
import { internalAction } from "../_generated/server";
import type { ClassificationResult } from "./providers/anthropic";
import {
	CLASSIFIER_MODEL,
	DISTILLER_MODEL,
	extractTextFromResponse,
	getAnthropicClient,
	parseClassificationResponse,
	thinkingOff,
} from "./providers/anthropic";
import {
	EMPTY_CATEGORIES,
	MODERATION_UNAVAILABLE,
	type ModerationResult,
} from "./providers/moderation";
import { classifierDeclined } from "./unread";

export const moderationAction = internalAction({
	args: { text: v.string() },
	handler: async (_ctx, args): Promise<ModerationResult> => {
		const apiKey = process.env.OPENAI_API_KEY;
		if (!apiKey) {
			return MODERATION_UNAVAILABLE;
		}
		const response = await fetch("https://api.openai.com/v1/moderations", {
			body: JSON.stringify({
				input: args.text,
				model: "omni-moderation-latest",
			}),
			headers: {
				Authorization: `Bearer ${apiKey}`,
				"Content-Type": "application/json",
			},
			method: "POST",
		});
		if (!response.ok) {
			throw new Error(`Moderation API returned ${response.status}`);
		}
		const data = await response.json();
		const result = data.results?.[0];
		if (!result) {
			throw new Error("Moderation API returned no result");
		}
		return {
			categories: { ...EMPTY_CATEGORIES, ...result.categories },
			categoryScores: result.category_scores ?? {},
			flagged: result.flagged ?? false,
		};
	},
});

function readingOf(raw: string): ClassificationResult | null {
	try {
		return parseClassificationResponse(raw);
	} catch {
		return null;
	}
}

export const classifierAction = internalAction({
	args: { systemPrompt: v.string(), userPrompt: v.string() },
	handler: async (_ctx, args): Promise<ClassificationResult> => {
		const anthropic = getAnthropicClient();
		const response = await anthropic.messages.create({
			max_tokens: 512,
			messages: [{ content: args.userPrompt, role: "user" }],
			model: CLASSIFIER_MODEL,
			system: args.systemPrompt,
			thinking: thinkingOff(CLASSIFIER_MODEL),
		});
		const raw = extractTextFromResponse(response);
		const reading = readingOf(raw);
		if (reading) {
			return reading;
		}
		const retryResponse = await anthropic.messages
			.create({
				max_tokens: 512,
				messages: [
					{ content: args.userPrompt, role: "user" },
					// The API rejects an empty turn, and a refusal can come back empty.
					...(raw ? [{ content: raw, role: "assistant" as const }] : []),
					{
						content:
							"Your response was not valid JSON. Respond with ONLY a valid JSON object, no other text.",
						role: "user",
					},
				],
				model: CLASSIFIER_MODEL,
				system: args.systemPrompt,
				thinking: thinkingOff(CLASSIFIER_MODEL),
			})
			// The first reply already gave no reading, so an outage here can't make it one.
			.catch((error: unknown) => {
				console.error("[classifierAction] the retry failed:", error);
				return null;
			});
		const corrected =
			retryResponse && readingOf(extractTextFromResponse(retryResponse));
		if (!corrected) {
			// Never the reply itself: a refusal can quote the entry back.
			console.error(
				"[classifierAction] no reading after two attempts:",
				response.stop_reason,
				retryResponse?.stop_reason
			);
			throw classifierDeclined();
		}
		return corrected;
	},
});

export const distillerAction = internalAction({
	args: { systemPrompt: v.string(), userPrompt: v.string() },
	handler: async (_ctx, args): Promise<string> => {
		const anthropic = getAnthropicClient();
		const response = await anthropic.messages.create({
			max_tokens: 200,
			messages: [{ content: args.userPrompt, role: "user" }],
			model: DISTILLER_MODEL,
			system: args.systemPrompt,
			thinking: thinkingOff(DISTILLER_MODEL),
		});
		return extractTextFromResponse(response).trim();
	},
});
