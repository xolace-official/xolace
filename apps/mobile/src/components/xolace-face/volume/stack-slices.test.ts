import { describe, expect, it } from "vitest";
import type { VolumeSlice } from "./engine/volume.ts";
import { keptAt, sliceGapPt, stackSlices } from "./stack-slices";

const slice = (at: number): VolumeSlice => ({
	at,
	axis: "z",
	box: { h: 1, w: 1, x: 0, y: 0 },
	d: `M${at} 0Z`,
	evenOdd: false,
	inset: at === 0 ? 0 : 1,
	loops: [],
});

// One part with slices every 0.5 units from -10 to 10.
const ats = Array.from({ length: 41 }, (_, i) => -10 + i / 2);
const stack = stackSlices([ats.map(slice)], (s) => Math.round(s.at * 2));

describe("stackSlices", () => {
	it("orders slices both ways for painting back to front", () => {
		expect(stack.rising.map((i) => stack.at[i])).toEqual(ats);
		expect(stack.falling.map((i) => stack.at[i])).toEqual([...ats].reverse());
	});

	it("marks the core and each part's ends as kept at every size", () => {
		const essential = ats.filter((_, i) => stack.essential[i] === 1);
		expect(essential).toEqual([-10, 0, 10]);
	});
});

describe("keptAt", () => {
	it("keeps fewer slices on smaller faces", () => {
		const count = (size: number) =>
			keptAt(stack, size).reduce((a, b) => a + b, 0);
		expect(count(260)).toBeGreaterThan(count(120));
		expect(count(120)).toBeGreaterThan(count(48));
	});

	it("always keeps the essential slices", () => {
		const kept = keptAt(stack, 24);
		stack.essential.forEach((e, i) => {
			if (e === 1) {
				expect(kept[i]).toBe(1);
			}
		});
	});

	it("spaces slices wider as the face gets smaller", () => {
		expect(sliceGapPt(260)).toBeLessThan(sliceGapPt(120));
		expect(sliceGapPt(120)).toBeLessThan(sliceGapPt(48));
	});
});
