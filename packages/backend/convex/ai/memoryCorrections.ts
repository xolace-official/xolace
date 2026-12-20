import type Anthropic from "@anthropic-ai/sdk";
import type { CorrectionPrompt } from "./prompts/memoryCorrections";
import {
	CLASSIFIER_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

export const MEMORY_CORRECTIONS_MODEL = CLASSIFIER_MODEL;

const MEMORY_CORRECTIONS_MAX_TOKENS = 600;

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
