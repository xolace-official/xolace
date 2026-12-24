import { describe, expect, it } from "vitest";
import {
	parseChatModerationResponse,
	shouldModerateChatMessage,
} from "./classify";

describe("shouldModerateChatMessage", () => {
	it("skips trivially short messages", () => {
		expect(shouldModerateChatMessage("ok")).toBe(false);
		expect(shouldModerateChatMessage("  yeah  ")).toBe(false);
		expect(shouldModerateChatMessage("kill myself")).toBe(true);
	});

	it("counts words in scripts without spaces", () => {
		expect(shouldModerateChatMessage("我不想活了")).toBe(true);
	});
});

describe("parseChatModerationResponse", () => {
	it("reads a fenced verdict", () => {
		expect(
			parseChatModerationResponse(
				'```json\n{"crisis":"crisis","harassment":false,"spam":false,"contact":false,"confidence":0.93}\n```'
			)
		).toEqual({
			confidence: 0.93,
			contact: false,
			crisis: "crisis",
			harassment: false,
			spam: false,
		});
	});
});
