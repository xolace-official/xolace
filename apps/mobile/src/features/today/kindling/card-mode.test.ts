import { describe, expect, it } from "vitest";
import { kindlingEmptyMode } from "./card-mode";

const MARK = { sessionId: "s1", startedAt: 1 };

const USED = {
	buyingMakesOne: true,
	nextFreeAt: 1,
	now: 0,
	status: "used",
} as const;

describe("kindlingEmptyMode", () => {
	it("on Plus, never waits for the free week", () => {
		const plus = { plus: "plus", week: undefined } as const;
		expect(kindlingEmptyMode({ ...plus, settingUp: MARK })).toBe("setting-up");
		expect(kindlingEmptyMode({ ...plus, settingUp: null })).toBe("open");
	});

	it("waits while the entitlement, the setting-up or a free member's week loads", () => {
		const free = {
			plus: "free",
			settingUp: null,
			week: USED,
		} as const;
		expect(kindlingEmptyMode({ ...free, plus: "loading" })).toBeUndefined();
		expect(
			kindlingEmptyMode({ ...free, settingUp: undefined })
		).toBeUndefined();
		expect(kindlingEmptyMode({ ...free, week: undefined })).toBeUndefined();
	});
});
