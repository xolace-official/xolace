import { describe, expect, it } from "vitest";
import { findVariant } from "./themes";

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
});
