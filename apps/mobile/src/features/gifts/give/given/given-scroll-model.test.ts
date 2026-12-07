import { describe, expect, it } from "vitest";
import { givenScrollY } from "./given-scroll-model";

const LAYOUT = {
	bottomInset: 34,
	contentHeight: 2000,
	headerHeight: 100,
	sectionY: 900,
	viewportHeight: 800,
};

describe("givenScrollY (#1032)", () => {
	it("puts the section just under the header", () => {
		expect(givenScrollY(LAYOUT)).toBe(800);
	});

	it("stops at the end, room under the content included, when the section can't reach the top", () => {
		// The Give screen on an iPhone 17, from the simulator.
		expect(
			givenScrollY({
				bottomInset: 34,
				contentHeight: 1211,
				headerHeight: 100.67,
				sectionY: 991.33,
				viewportHeight: 874,
			})
		).toBe(371);
	});

	it("never scrolls above the top", () => {
		expect(givenScrollY({ ...LAYOUT, sectionY: 40 })).toBe(0);
		expect(givenScrollY({ ...LAYOUT, contentHeight: 600 })).toBe(0);
	});
});
