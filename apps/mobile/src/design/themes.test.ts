import { describe, expect, it } from "vitest";
import { findVariant, oppositeVariant, themeVariant, VARIANTS } from "./themes";

const SAVED_THEME_IDS = [
	"default",
	"quiet",
	"reverie",
	"human",
	"nightly",
	"emerald",
	"rose",
	"platinum",
	"velvet",
	"noir",
	"playful",
];

const SAVED_VARIANTS = [
	"light",
	"dark",
	...SAVED_THEME_IDS.filter((id) => id !== "default").flatMap((id) => [
		`${id}-light`,
		`${id}-dark`,
	]),
];

describe("theme registry", () => {
	it("still draws every theme name production users may have saved", () => {
		for (const name of SAVED_VARIANTS) {
			expect(findVariant(name)?.name, name).toBe(name);
		}
	});

	it("resolves every saved theme id in both modes to its own variant", () => {
		for (const id of SAVED_THEME_IDS) {
			for (const mode of ["light", "dark"] as const) {
				const expected = id === "default" ? mode : `${id}-${mode}`;
				expect(themeVariant(id, mode)).toBe(expected);
			}
		}
	});

	it("falls back to Default for an id this build doesn't know", () => {
		expect(themeVariant("ghost", "dark")).toBe("dark");
		expect(themeVariant("ghost", "light")).toBe("light");
	});

	it("finds no variant for a value that isn't a theme name", () => {
		expect(findVariant("system")).toBeUndefined();
		expect(findVariant(null)).toBeUndefined();
	});

	it("toggles every variant to its other mode and back", () => {
		for (const { name, base } of VARIANTS) {
			const other = oppositeVariant(name);
			expect(findVariant(other)?.base, name).not.toBe(base);
			expect(oppositeVariant(other)).toBe(name);
		}
	});
});
