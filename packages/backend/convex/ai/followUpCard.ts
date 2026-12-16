// Model call for the follow-up check-in card (#534: model calls live under
// convex/ai/). Throws on API failure; the caller owns the fallback card.

import {
	extractTextFromResponse,
	FOLLOW_UP_CARD_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

export async function writeFollowUpCard(prompt: {
	system: string;
	user: string;
}): Promise<string> {
	const response = await getAnthropicClient().messages.create({
		max_tokens: 120,
		messages: [{ content: prompt.user, role: "user" }],
		model: FOLLOW_UP_CARD_MODEL,
		system: prompt.system,
		thinking: thinkingOff(FOLLOW_UP_CARD_MODEL),
	});
	return extractTextFromResponse(response);
}

/** Room for one anchor question. */
const ANCHOR_QUESTION_MAX_TOKENS = 120;

/**
 * A follow-up's anchor question (#1104), whole: the caller reads its text
 * and records its cost in the memory cost ledger. Throws on API failure; the
 * caller keeps the first text.
 */
export async function writeAnchorQuestion(
	prompt: { system: string; user: string },
	/** An event's two questions (#1107) need room for both. */
	maxTokens = ANCHOR_QUESTION_MAX_TOKENS
) {
	return await getAnthropicClient().messages.create({
		max_tokens: maxTokens,
		messages: [{ content: prompt.user, role: "user" }],
		model: FOLLOW_UP_CARD_MODEL,
		system: prompt.system,
		thinking: thinkingOff(FOLLOW_UP_CARD_MODEL),
	});
}
