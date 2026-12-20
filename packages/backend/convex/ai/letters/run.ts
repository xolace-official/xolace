import type { LetterCheckDeps } from "../../letters/decide";
import { within } from "../../lib/deadline";
import { checkWordsSafety, SAFETY_DEADLINE_MS } from "../intake/read";
import {
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "../providers/anthropic";
import {
	buildLetterCheckPrompt,
	LETTER_CHECK_MODEL,
	type LetterVerdict,
	parseLetterCheckResponse,
} from "./check";
import { letterPhrasePeak } from "./floor";

const REQUEST_OPTIONS = { maxRetries: 1, timeout: 5000 };

const MAX_TOKENS = 240;

export async function classifyLetter(
	text: string
): Promise<LetterVerdict | null> {
	const abort = new AbortController();
	const prompt = buildLetterCheckPrompt(text);
	const call = getAnthropicClient()
		.messages.create(
			{
				max_tokens: MAX_TOKENS,
				messages: [{ content: prompt.user, role: "user" }],
				model: LETTER_CHECK_MODEL,
				system: prompt.system,
				thinking: thinkingOff(LETTER_CHECK_MODEL),
			},
			{ ...REQUEST_OPTIONS, signal: abort.signal }
		)
		.then((response) =>
			parseLetterCheckResponse(extractTextFromResponse(response))
		)
		.catch((err: unknown) => {
			if (!abort.signal.aborted) {
				console.error("[letters] classifier failed", err);
			}
			return null;
		});
	return await within(
		call,
		SAFETY_DEADLINE_MS,
		() => {
			console.error("[letters] classifier past the safety deadline");
			return null;
		},
		abort
	);
}

export const letterCheckDeps: LetterCheckDeps = {
	classify: classifyLetter,
	safety: (text) => checkWordsSafety(text, letterPhrasePeak),
};
