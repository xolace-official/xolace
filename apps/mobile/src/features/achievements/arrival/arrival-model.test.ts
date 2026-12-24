import { describe, expect, it } from "vitest";
import { mayArrive } from "@/features/achievements/arrival/arrival-model";

describe("mayArrive (the quiet-moment gate, #693)", () => {
	it.each([
		"/crisis-resources/call",
		"/voice-vent",
		"/talk",
		"/session-end",
		"/chat/conversation_1",
		"/check-in",
		"/player",
	])("never interrupts %s", (pathname) => {
		expect(mayArrive({ homeBusy: false, pathname, presented: false })).toBe(
			false
		);
	});
});
