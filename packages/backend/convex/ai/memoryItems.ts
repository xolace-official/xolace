import type Anthropic from "@anthropic-ai/sdk";
import type { ExtractionPrompt } from "./prompts/memoryItems";
import {
	CLASSIFIER_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

/** The model that extracts memory items (#1078): a quick, cheap pass. */
export const MEMORY_ITEMS_MODEL = CLASSIFIER_MODEL;

/** Output budget of one extraction call. */
const MEMORY_ITEMS_MAX_TOKENS = 2000;

/**
 * Ask the model which memory items a user's sessions hold
 * (`buildExtractionPrompt`); the caller parses the reply, applies the
 * extraction policy and records the call in the memory cost ledger. `roomy`
 * doubles the output budget: for one session whose reply was cut short.
 */
export async function requestMemoryItems(
	prompt: ExtractionPrompt,
	opts: { roomy?: boolean } = {}
): Promise<Anthropic.Message> {
	return await getAnthropicClient().messages.create({
		max_tokens: MEMORY_ITEMS_MAX_TOKENS * (opts.roomy ? 2 : 1),
		messages: [{ content: prompt.user, role: "user" }],
		model: MEMORY_ITEMS_MODEL,
		system: prompt.system,
		thinking: thinkingOff(MEMORY_ITEMS_MODEL),
	});
}
