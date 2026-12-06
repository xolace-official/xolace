import { describe, expect, test } from "bun:test";

import { eslintDirsOf } from "./workspace";

describe("eslintDirsOf", () => {
	test("reads the ESLint targets of a biome-then-eslint script", () => {
		expect(eslintDirsOf("biome check . && eslint convex")).toEqual(["convex"]);
		expect(eslintDirsOf("  biome check .  &&  eslint src lib ")).toEqual([
			"src",
			"lib",
		]);
	});

	test("is empty for any other script, or one with ESLint flags", () => {
		expect(eslintDirsOf(undefined)).toEqual([]);
		expect(eslintDirsOf("biome check .")).toEqual([]);
		expect(eslintDirsOf("eslint convex")).toEqual([]);
		expect(eslintDirsOf("biome check . && eslint --fix convex")).toEqual([]);
		expect(eslintDirsOf("biome check src && eslint convex")).toEqual([]);
	});
});
