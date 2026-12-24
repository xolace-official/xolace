import { describe, expect, test } from "bun:test";

import { mergeConvexApi } from "./merge-convex-api";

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
	test("drops a module one side removed while the other added one", () => {
		const base = apiWith(["admin/audio", "letters", "talk"]);
		const ours = apiWith(["admin/audio", "talk"]);
		const theirs = apiWith(["admin/audio", "letters", "notes", "talk"]);
		expect(mergeConvexApi(base, ours, theirs)).toBe(
			apiWith(["admin/audio", "notes", "talk"])
		);
	});

	test("gives up when both sides change the same text differently", () => {
		const base = apiWith(["letters"]);
		const ours = apiWith(["letters"], "  a: string;");
		const theirs = apiWith(["letters"], "  a: boolean;");
		expect(mergeConvexApi(base, ours, theirs)).toBeUndefined();
	});
});
