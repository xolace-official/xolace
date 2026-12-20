import type Anthropic from "@anthropic-ai/sdk";
import type { ExtractionPrompt } from "./prompts/memoryItems";
import {
	CLASSIFIER_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

export const MEMORY_ITEMS_MODEL = CLASSIFIER_MODEL;

const MEMORY_ITEMS_MAX_TOKENS = 2000;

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
