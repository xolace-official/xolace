import { describe, expect, it } from "vitest";
import { givenScroll } from "./given-scroll-model";

const LAYOUT = {
	contentHeight: 2000,
	headerHeight: 100,
	sectionY: 900,
	viewportHeight: 800,
};

describe("givenScroll (#1032)", () => {
	it("puts the section just under the header", () => {
		expect(givenScroll(LAYOUT)).toEqual({ y: 800 });
	});

	it("scrolls to the end when the section can't reach the top", () => {
		expect(givenScroll({ ...LAYOUT, sectionY: 1400 })).toBe("end");
		expect(givenScroll({ ...LAYOUT, contentHeight: 600 })).toBe("end");
	});

	it("never scrolls above the top", () => {
		expect(givenScroll({ ...LAYOUT, sectionY: 40 })).toEqual({ y: 0 });
	});
});
