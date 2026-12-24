import { describe, expect, test } from "bun:test";

import { findLooseSuppressions } from "./check-suppressions";

// Built at runtime so the repo-wide scan does not read these fixtures as directives.
const LINE = ["/", "/"].join("");
const BLOCK = ["/", "*"].join("");

const lines = (text: string) =>
	findLooseSuppressions(text).map((found) => found.line);

describe("findLooseSuppressions", () => {
	test("rejects blanket lint and lint/plugin suppressions", () => {
		const text = [
			`${LINE} biome-ignore lint: anything`,
			"ok();",
			`${BLOCK} biome-ignore lint/plugin: every plugin */`,
			`${LINE} biome-ignore lint/style/noVar lint/plugin: mixed`,
		].join("\n");
		expect(lines(text)).toEqual([1, 3, 4]);
	});
});
