import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { mergeConvexApi } from "./merge-convex-api";

const API = readFileSync(
	join(import.meta.dir, "../packages/backend/convex/_generated/api.d.ts"),
	"utf8"
);

const apiWith = (modules: readonly string[], components = "  a: number;") =>
	[
		"/* eslint-disable */",
		...modules.map(
			(path) =>
				`import type * as ${path.replace("/", "_")} from "../${path}.js";`
		),
		"",
		'import type { ApiFromModules } from "convex/server";',
		"",
		"declare const fullApi: ApiFromModules<{",
		...modules.map((path) => {
			const key = path.includes("/") ? `"${path}"` : path;
			return `  ${key}: typeof ${path.replace("/", "_")};`;
		}),
		"}>;",
		"",
		"export declare const components: {",
		components,
		"};",
		"",
	].join("\n");

describe("mergeConvexApi", () => {
	test("leaves the real file unchanged when nothing changed", () => {
		expect(mergeConvexApi(API, API, API)).toBe(API);
	});

	test("keeps modules both sides added next to each other, sorted", () => {
		const base = apiWith(["admin/audio", "letters"]);
		const ours = apiWith(["admin/audio", "admin/bells", "letters"]);
		const theirs = apiWith(["admin/audio", "admin/bins", "letters"]);
		expect(mergeConvexApi(base, ours, theirs)).toBe(
			apiWith(["admin/audio", "admin/bells", "admin/bins", "letters"])
		);
	});

	test("drops a module one side removed while the other added one", () => {
		const base = apiWith(["admin/audio", "letters", "talk"]);
		const ours = apiWith(["admin/audio", "talk"]);
		const theirs = apiWith(["admin/audio", "letters", "notes", "talk"]);
		expect(mergeConvexApi(base, ours, theirs)).toBe(
			apiWith(["admin/audio", "notes", "talk"])
		);
	});

	test("merges a change outside the module lists", () => {
		const base = apiWith(["letters"]);
		const ours = apiWith(["letters", "notes"]);
		const theirs = apiWith(["letters"], "  a: number;\n  b: number;");
		expect(mergeConvexApi(base, ours, theirs)).toBe(
			apiWith(["letters", "notes"], "  a: number;\n  b: number;")
		);
	});

	test("gives up when both sides change the same text differently", () => {
		const base = apiWith(["letters"]);
		const ours = apiWith(["letters"], "  a: string;");
		const theirs = apiWith(["letters"], "  a: boolean;");
		expect(mergeConvexApi(base, ours, theirs)).toBeUndefined();
	});

	test("gives up on a file that isn't codegen's shape", () => {
		expect(mergeConvexApi("x", "y", "z")).toBeUndefined();
	});
});
