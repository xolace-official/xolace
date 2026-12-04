import { describe, expect, it } from "vitest";
import { coverHue } from "./piece-cover";

describe("coverHue: a default cover tinted from the piece's id", () => {
	it("is a whole degree, the same every time for one piece", () => {
		const hue = coverHue("k17abc");
		expect(Number.isInteger(hue)).toBe(true);
		expect(hue).toBeGreaterThanOrEqual(0);
		expect(hue).toBeLessThan(360);
		expect(coverHue("k17abc")).toBe(hue);
	});

	it("differs between pieces", () => {
		const hues = new Set(
			["k17abc", "k17abd", "j9zz01", "m2pq88", "n0aa00"].map(coverHue)
		);
		expect(hues.size).toBe(5);
	});
});
