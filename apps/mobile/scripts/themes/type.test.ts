import { describe, expect, it } from "vitest";
import { FIXED_FACES, FONT_ROLES } from "../../src/design/font-pairs";
import { TYPE } from "../../src/design/type";
import { declared, read } from "./test-files";
import { renderTypeClasses, renderTypeCss } from "./type";

describe("type utilities", () => {
	const css = read("src/themes/type.generated.css");

	it("committed files are what font-pairs.ts and type.ts build (run `bun run themes`)", () => {
		expect(css).toBe(renderTypeCss());
		expect(read("src/design/type-classes.generated.ts")).toBe(
			renderTypeClasses()
		);
	});

	it("every utility's face is a declared role or fixed face", () => {
		const vars = declared(css);
		for (const [name, style] of Object.entries(TYPE)) {
			expect(vars.has(`--font-${style.font}`), name).toBe(true);
		}
		for (const role of FONT_ROLES) {
			expect(vars.has(`--font-${role}`), role).toBe(true);
		}
		for (const face of Object.keys(FIXED_FACES)) {
			expect(vars.has(`--font-${face}`), face).toBe(true);
		}
	});

	it("is imported by global.css after the themes", () => {
		const global = read("src/global.css");
		const themes = global.indexOf('@import "./themes/themes.generated.css"');
		const type = global.indexOf('@import "./themes/type.generated.css"');
		expect(themes).toBeGreaterThan(-1);
		expect(type).toBeGreaterThan(themes);
	});

	it("never clashes with a font class production already declares", () => {
		const global = read("src/global.css");
		for (const name of [...FONT_ROLES, ...Object.keys(FIXED_FACES)]) {
			expect(declared(global).has(`--font-${name}`), name).toBe(false);
		}
	});
});
