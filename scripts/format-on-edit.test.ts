import { describe, expect, test } from "bun:test";

import { editedFile, withCwd } from "./format-on-edit";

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

describe("withCwd", () => {
	test("replaces cwd and keeps the rest of the payload", () => {
		const payload = JSON.stringify({
			cwd: "/main",
			tool_input: { file_path: "/main/.claude/worktrees/w/a.ts" },
		});
		expect(JSON.parse(withCwd(payload, "/main/.claude/worktrees/w"))).toEqual({
			cwd: "/main/.claude/worktrees/w",
			tool_input: { file_path: "/main/.claude/worktrees/w/a.ts" },
		});
	});
});
