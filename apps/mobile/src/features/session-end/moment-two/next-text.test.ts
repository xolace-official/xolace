import { describe, expect, it } from "vitest";
import { COPY } from "../copy";
import { FREE, FREE_OFF, FREE_SAME_DAY, STATE } from "../dev/fixtures";
import { nextFreeLine, nextText } from "./next-text";

const NAMES = { family: "Family", work: "Work & Studies" } as const;
const partName = (d: string) => NAMES[d as keyof typeof NAMES] ?? d;

describe("nextText", () => {
	it("has no words for an insights card without its part", () => {
		expect(nextText("unlock", STATE.cards, partName)).toBeNull();
	});

	it("pitches a kindling only when buying Xolace+ makes one, and dates the next free one unless they're off", () => {
		const { makesOne, notToday } = COPY.next.kfree;
		const pitch = (state: typeof FREE) =>
			nextText("kfree", state.cards, partName);
		expect(pitch(FREE_OFF)).toEqual(makesOne);

		const dated = pitch(FREE);
		expect(dated?.title).toBe(makesOne.title);
		expect(dated?.sub.split("\n")).toEqual([
			makesOne.sub,
			expect.stringContaining("Next free one from "),
		]);
		expect(pitch(FREE_SAME_DAY)?.title).toBe(notToday.title);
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
