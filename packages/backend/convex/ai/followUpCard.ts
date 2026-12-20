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

const ANCHOR_QUESTION_MAX_TOKENS = 120;

export async function writeAnchorQuestion(
	prompt: { system: string; user: string },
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
