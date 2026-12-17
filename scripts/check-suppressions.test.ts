import { describe, expect, test } from "bun:test";

import { findLooseSuppressions } from "./check-suppressions";

// Built at runtime so the repo-wide scan does not read these fixtures as directives.
const LINE = ["/", "/"].join("");
const BLOCK = ["/", "*"].join("");

const lines = (text: string) =>
	findLooseSuppressions(text).map((found) => found.line);

describe("findLooseSuppressions", () => {
	test("allows one named rule or plugin with a reason", () => {
		const text = [
			`${LINE} biome-ignore lint/plugin/no-unreasoned-effect: a window keydown listener`,
			`${LINE} biome-ignore lint/performance/noAwaitInLoops: order matters`,
			`{${BLOCK} biome-ignore lint/a11y/useAltText: decorative */}`,
			`${LINE} biome-ignore-all lint/style/useNamingConvention: generated names`,
		].join("\n");
		expect(lines(text)).toEqual([]);
	});

	test("rejects blanket lint and lint/plugin suppressions", () => {
		const text = [
			`${LINE} biome-ignore lint: anything`,
			"ok();",
			`${BLOCK} biome-ignore lint/plugin: every plugin */`,
			`${LINE} biome-ignore lint/style/noVar lint/plugin: mixed`,
		].join("\n");
		expect(lines(text)).toEqual([1, 3, 4]);
	});

	test("rejects file-wide and range suppressions of a plugin, once per range", () => {
		const text = [
			`${LINE} biome-ignore-all lint/plugin/no-unreasoned-effect: whole file`,
			`${LINE} biome-ignore-start lint/plugin/no-unreasoned-effect: a range`,
			"useEffect(() => {});",
			`${LINE} biome-ignore-end lint/plugin/no-unreasoned-effect: a range`,
		].join("\n");
		expect(lines(text)).toEqual([1, 2]);
	});

	test("ignores the directive's name in prose and strings", () => {
		const text = [
			" *   - `biome-ignore lint: …` silences every rule",
			'const hint = "biome-ignore-all lint/plugin: no";',
		].join("\n");
		expect(lines(text)).toEqual([]);
	});
});
