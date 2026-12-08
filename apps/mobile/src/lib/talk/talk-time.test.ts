import { describe, expect, it } from "vitest";
import { talkCredits, tooFewToTalk } from "./talk-time";

describe("talk's credits (#967)", () => {
	it("are unknown while loading or while a talk's charge is settling", () => {
		expect(talkCredits(undefined)).toBeUndefined();
		expect(talkCredits({ settling: true, total: 0 })).toBeUndefined();
		expect(talkCredits({ settling: false, total: 0 })).toBe(0);
	});

	it("are too few under the 2-minute minimum, never while unknown", () => {
		expect(tooFewToTalk(119)).toBe(true);
		expect(tooFewToTalk(120)).toBe(false);
		expect(tooFewToTalk(undefined)).toBe(false);
	});
});
