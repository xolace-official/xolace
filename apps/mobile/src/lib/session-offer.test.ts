import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Files in a worker share loaded modules: another may have read the flag already.
beforeEach(() => {
	vi.resetModules();
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.resetModules();
});

it.each([
	["1", "ai/xolacers/suggest:sessionOffer"],
	["0", "ai/xolacers/suggest:sessionSuggestion"],
	["", "ai/xolacers/suggest:sessionSuggestion"],
	[undefined, "ai/xolacers/suggest:sessionSuggestion"],
])(
	"asks as the chat this build has, EXPO_PUBLIC_CHAT_V1: %s",
	async (set, path) => {
		vi.stubEnv("EXPO_PUBLIC_CHAT_V1", set);
		const { SESSION_OFFER } = await import("./session-offer");
		expect(getFunctionName(SESSION_OFFER)).toBe(path);
	}
);
