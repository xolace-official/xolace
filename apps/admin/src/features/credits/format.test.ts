import { describe, expect, it } from "vitest";

import { talkMinutesOf } from "./format";

describe("talkMinutesOf", () => {
	it("names whole talk minutes, rounded down, as the app does", () => {
		expect(talkMinutesOf(0)).toBe("no talk minutes");
		expect(talkMinutesOf(59)).toBe("under a talk minute");
		expect(talkMinutesOf(60)).toBe("1 talk minute");
		expect(talkMinutesOf(119)).toBe("1 talk minute");
		expect(talkMinutesOf(1800)).toBe("30 talk minutes");
		expect(talkMinutesOf(360_000)).toBe("6,000 talk minutes");
	});
});
