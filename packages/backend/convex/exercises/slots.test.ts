import { describe, expect, it } from "vitest";
import { saidByUser } from "./slots";

describe("saidByUser", () => {
	const wrote =
		"Honestly? I’m so TIRED of feeling one step behind, at work and at home.";

	it("refuses a phrase only the mirror used", () => {
		const mirror = "It sounds like you’re carrying a lot right now.";
		expect(saidByUser("carrying a lot", mirror)).toBe(true);
		expect(saidByUser("carrying a lot", wrote)).toBe(false);
	});
});
