import type Anthropic from "@anthropic-ai/sdk";
import type { ProfilePrompt } from "./prompts/memoryProfile";
import {
	CLASSIFIER_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

/** The model that writes the memory profile from memory items (#1083). */
export const MEMORY_PROFILE_MODEL = CLASSIFIER_MODEL;

/** Output budget of one build: the profile is capped near 800 tokens. */
const MEMORY_PROFILE_MAX_TOKENS = 1500;

/**
 * Ask the model for a user's memory profile lines (`buildProfilePrompt`);
 * the caller parses the reply, holds it to the items it may rest on and
 * records the call in the memory cost ledger.
 */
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
