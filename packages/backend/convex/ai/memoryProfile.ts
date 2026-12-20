import type Anthropic from "@anthropic-ai/sdk";
import type { ProfilePrompt } from "./prompts/memoryProfile";
import {
	CLASSIFIER_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

export const MEMORY_PROFILE_MODEL = CLASSIFIER_MODEL;

const MEMORY_PROFILE_MAX_TOKENS = 1500;

export async function requestMemoryProfile(
	prompt: ProfilePrompt
): Promise<Anthropic.Message> {
	return await getAnthropicClient().messages.create({
		max_tokens: MEMORY_PROFILE_MAX_TOKENS,
		messages: [{ content: prompt.user, role: "user" }],
		model: MEMORY_PROFILE_MODEL,
		system: prompt.system,
		thinking: thinkingOff(MEMORY_PROFILE_MODEL),
	});
}
