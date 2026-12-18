import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { passKey, readPass, writePass } from "./pass-cache";

// A stale key reports a pass for code that was never checked, so every way
// the checked code can change must change the key.
describe("passKey", () => {
	let root: string;
	let base: string;
	const run = (...args: string[]) =>
		spawnSync("git", args, { cwd: root, encoding: "utf8" }).stdout.trim();
	const key = (untracked: string[] = [], options = ["full suites"]) =>
		passKey(root, base, untracked, options);

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "pass-cache-"));
		run("init", "-q");
		run("config", "user.email", "test@example.com");
		run("config", "user.name", "test");
		writeFileSync(join(root, "a.ts"), "export const a = 1;\n");
		run("add", ".");
		run("commit", "-qm", "base");
		base = run("rev-parse", "HEAD");
	});

	afterEach(() => {
		rmSync(root, { force: true, recursive: true });
	});

	test("stays the same while nothing changes", () => {
		expect(key()).toBe(key());
	});

	test("changes with an unstaged, a staged or a committed edit", () => {
		const clean = key();
		writeFileSync(join(root, "a.ts"), "export const a = 2;\n");
		const unstaged = key();
		expect(unstaged).not.toBe(clean);
		run("add", "a.ts");
		expect(key()).toBe(unstaged);
		run("commit", "-qm", "edit");
		expect(key()).toBe(unstaged);
		writeFileSync(join(root, "a.ts"), "export const a = 3;\n");
		expect(key()).not.toBe(unstaged);
	});

	test("changes with an untracked file's contents", () => {
		writeFileSync(join(root, "b.ts"), "export const b = 1;\n");
		const first = key(["b.ts"]);
		expect(first).not.toBe(key());
		writeFileSync(join(root, "b.ts"), "export const b = 2;\n");
		expect(key(["b.ts"])).not.toBe(first);
	});

	test("changes with the run's options", () => {
		expect(key([], ["quick"])).not.toBe(key([], ["full suites"]));
	});

	test("a stored pass answers only its own key", () => {
		const k = key();
		writePass(root, { at: "2026-01-01T00:00:00.000Z", key: k, summary: [] });
		expect(readPass(root, k)?.key).toBe(k);
		writeFileSync(join(root, "a.ts"), "export const a = 2;\n");
		expect(readPass(root, key())).toBeUndefined();
	});
});
