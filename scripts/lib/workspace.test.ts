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
});
