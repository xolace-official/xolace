import { describe, expect, it } from "vitest";
import { asksFollowUp, followUpBucket, moodOf } from "./mood-scale";

describe("moodOf", () => {
	it("maps steps to the saved word", () => {
		expect(moodOf(0)).toBe("same");
		expect(moodOf(-3)).toBe("heavier");
		expect(moodOf(2)).toBe("lighter");
	});
});

describe("the heavier follow-up", () => {
	it("asks only from step −3 down", () => {
		expect(asksFollowUp(null)).toBe(false);
		expect(asksFollowUp(-2)).toBe(false);
		expect(asksFollowUp(-3)).toBe(true);
		expect(asksFollowUp(-5)).toBe(true);
	});

	it("asks the heavier question from −4", () => {
		expect(followUpBucket(-3)).toBe("mid");
		expect(followUpBucket(-4)).toBe("high");
		expect(followUpBucket(-5)).toBe("high");
	});
});
