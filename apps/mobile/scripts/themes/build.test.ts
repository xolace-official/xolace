import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { VARIANTS } from "../../src/design/themes";
import { HEROUI, renderThemeNames, renderThemesCss } from "./build";
import { declared, heroStyles, read } from "./test-files";

const UNIWIND_THEMES = /themes: readonly \[([^\]]*)\]/;
const QUOTED = /'([^']+)'/g;

describe("theme generator", () => {
	it("committed files are what the registry builds (run `bun run themes`)", () => {
		expect(read("src/themes/themes.generated.css")).toBe(renderThemesCss());
		expect(read("src/design/theme-names.generated.json")).toBe(
			renderThemeNames()
		);
	});

	it("registers every variant with Uniwind, in the generated order", () => {
		const types = read("src/uniwind-types.d.ts");
		const listed = types.match(UNIWIND_THEMES)?.[1] ?? "";
		const names = [...listed.matchAll(QUOTED)].map((m) => m[1]);
		expect(names).toEqual(VARIANTS.map((v) => v.name));
	});

	it("sets every variable HeroUI Native's own themes set", () => {
		// Its per-theme variables live in @layer theme; the ones above it are global.
		const css = readFileSync(join(heroStyles, "variables.css"), "utf8");
		const themed = css.slice(css.indexOf("@layer theme"));
		const theirs = [...declared(themed)].map((v) => v.slice(2));
		const ours = new Set<string>(HEROUI);
		expect(theirs.filter((v) => !ours.has(v))).toEqual([]);
	});
});
