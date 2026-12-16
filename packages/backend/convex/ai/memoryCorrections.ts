import type Anthropic from "@anthropic-ai/sdk";
import type { CorrectionPrompt } from "./prompts/memoryCorrections";
import {
	CLASSIFIER_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

/** The model that reads a user's words for corrections (#1082): quick and cheap. */
export const MEMORY_CORRECTIONS_MODEL = CLASSIFIER_MODEL;

/** Output budget of one correction call: a few short sentences at most. */
const MEMORY_CORRECTIONS_MAX_TOKENS = 600;

/**
 * Ask the model which kept memory items a user's words correct
 * (`buildCorrectionPrompt`); the caller parses the reply, applies the
 * correction policy and records the call in the memory cost ledger.
 */
export async function requestCorrections(
	prompt: CorrectionPrompt,
	signal?: AbortSignal
): Promise<Anthropic.Message> {
	return await getAnthropicClient().messages.create(
		{
			max_tokens: MEMORY_CORRECTIONS_MAX_TOKENS,
			messages: [{ content: prompt.user, role: "user" }],
			model: MEMORY_CORRECTIONS_MODEL,
			system: prompt.system,
			thinking: thinkingOff(MEMORY_CORRECTIONS_MODEL),
		},
		{ signal }
	);
}
