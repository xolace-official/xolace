import { describe, expect, it } from "vitest";
import { STATE } from "../dev/fixtures";
import { nextFreeLine, nextText } from "./next-text";

const NAMES = { family: "Family", work: "Work & Studies" } as const;
const partName = (d: string) => NAMES[d as keyof typeof NAMES] ?? d;

describe("nextText", () => {
	it("has no words for an insights card without its part", () => {
		expect(nextText("unlock", STATE.cards, partName)).toBeNull();
	});

	it("dates the next free kindling by the device's days, not by 24 hours", () => {
		const now = new Date(2026, 11, 23, 22, 0).getTime();
		const line = (...at: [number, number, number, number, number]) =>
			nextFreeLine(new Date(...at).getTime(), now, "en-GB");
		expect(line(2026, 11, 23, 23, 30)).toBe("Next free one later today");
		expect(line(2026, 11, 24, 0, 30)).toBe("Next free one from tomorrow");
		expect(line(2026, 11, 30, 9, 0)).toBe("Next free one from 30 Dec");
	});
});
