import { describe, expect, test } from "bun:test";

import { editedFile } from "./format-on-edit";

describe("editedFile", () => {
	test("reads tool_input.file_path", () => {
		expect(
			editedFile(
				JSON.stringify({ cwd: "/x", tool_input: { file_path: "/repo/a.ts" } })
			)
		).toBe("/repo/a.ts");
	});

	test("is undefined without a file path or with bad JSON", () => {
		expect(editedFile(JSON.stringify({ tool_input: {} }))).toBeUndefined();
		expect(editedFile(JSON.stringify({ tool_input: { file_path: "" } }))).toBe(
			undefined
		);
		expect(editedFile("not json")).toBeUndefined();
		expect(editedFile("null")).toBeUndefined();
	});
});
