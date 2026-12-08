import { describe, expect, it } from "vitest";
import { applyAudioFence } from "./mirrorAudioTags";

describe("applyAudioFence", () => {
	it("keeps tags in ttsText but strips them from displayText for premium", () => {
		const { ttsText, displayText } = applyAudioFence({
			isFallback: false,
			isPremium: true,
			mirrorText: "[sighs] I hear you.",
		});
		expect(ttsText).toBe("[sighs] I hear you.");
		expect(displayText).toBe("I hear you.");
	});
});
