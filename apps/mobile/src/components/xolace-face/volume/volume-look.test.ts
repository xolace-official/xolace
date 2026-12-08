import { describe, expect, it } from "vitest";
import { PALETTES } from "../face-palette";
import { type LookColors, lookSpec } from "./volume-look";

const colors: LookColors = {
	accent: "rgb(1, 1, 1)",
	blush: "b",
	brow: "w",
	glint: "g",
	highlight: "h",
	ink: "i",
	muted: "rgb(2, 2, 2)",
	palette: "brand",
	sclera: "s",
};
const face = { beak: false, eyes: "round" as const, full: false };

describe("lookSpec", () => {
	it("fills a body with its palette's gradient", () => {
		const spec = lookSpec(colors, face);
		expect(spec.stops).toEqual(PALETTES.brand.stops);
		expect(spec.mouth).toBe(PALETTES.brand.mouth);
	});

	it("fills theme and muted bodies solid, with the ink as the mouth", () => {
		const theme = lookSpec({ ...colors, palette: "theme" }, face);
		expect(theme.stops).toBeNull();
		expect(theme.solid).toBe(colors.accent);
		expect(theme.mouth).toBe(colors.ink);
		expect(lookSpec({ ...colors, palette: "muted" }, face).solid).toBe(
			colors.muted
		);
	});

	it("keys looks by everything that changes the paints", () => {
		const a = lookSpec(colors, face);
		expect(lookSpec(colors, face).key).toBe(a.key);
		expect(lookSpec(colors, { ...face, full: true }).key).not.toBe(a.key);
		expect(lookSpec({ ...colors, ink: "x" }, face).key).not.toBe(a.key);
	});
});
