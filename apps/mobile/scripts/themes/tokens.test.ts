import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REQUIRED } from "./build";
import { declared, heroStyles, read, sourceFiles } from "./test-files";

const COLOR_LITERAL = /["'`](--color-[a-z0-9-]*[a-z0-9])["'`]/g;
const COLOR_UTILITY =
	/(?<![\w-])(?:bg|text|border(?:-[trblxyse])?|ring|fill|stroke|from|via|to|outline|divide|decoration|caret|placeholder|shadow)-([a-z][a-z0-9-]*[a-z0-9])(?:\/\d+)?(?![\w-])/g;

const tokens = new Set([
	...declared(read("src/global.css")),
	...declared(readFileSync(join(heroStyles, "theme.css"), "utf8")),
]);
const sources = sourceFiles().map((file) => readFileSync(file, "utf8"));

describe("production token names the screens use", () => {
	it("declares every --color-* name the source reads by string", () => {
		const known = new Set(["--color-chart-1", "--color-chart-3"]);
		const missing = new Set<string>();
		for (const source of sources) {
			for (const [, name] of source.matchAll(COLOR_LITERAL)) {
				if (!(tokens.has(name) || known.has(name))) {
					missing.add(name);
				}
			}
		}
		expect([...missing]).toEqual([]);
	});

	it("maps a class name for every theme variable a className uses", () => {
		const themed = new Set(REQUIRED);
		const unmapped = new Set<string>();
		for (const source of sources) {
			for (const [, name] of source.matchAll(COLOR_UTILITY)) {
				if (themed.has(name) && !tokens.has(`--color-${name}`)) {
					unmapped.add(name);
				}
			}
		}
		expect([...unmapped]).toEqual([]);
	});
});
