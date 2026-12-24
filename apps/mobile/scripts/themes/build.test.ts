import { describe, expect, it } from "vitest";
import { renderThemeNames, renderThemesCss } from "./build";
import { read } from "./test-files";

describe("theme generator", () => {
	it("committed files are what the registry builds (run `bun run themes`)", () => {
		expect(read("src/themes/themes.generated.css")).toBe(renderThemesCss());
		expect(read("src/design/theme-names.generated.json")).toBe(
			renderThemeNames()
		);
	});
});
