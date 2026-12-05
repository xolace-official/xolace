/**
 * PostToolUse hook for Write|Edit (`.claude/settings.json`): runs
 * `ultracite fix --hook` on the file an agent just wrote.
 *
 * Ultracite must start inside the edited file's own checkout. Claude Code
 * starts hooks from the main checkout, where `.claude/worktrees/` is
 * gitignored, so Biome skipped every worktree file ("Checked 0 files"). This
 * finds the file's checkout, points the payload's `cwd` at it and runs there.
 * Files outside any git checkout (scratchpads, ~/.claude) are left alone.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { findRepoRoot } from "./lib/workspace";

const ULTRACITE_ARGS = [
	"ultracite",
	"fix",
	"--skip=correctness/noUnusedImports",
	"--hook",
] as const;

/** The edited file's path from a hook payload, if it names one. */
export const editedFile = (payload: string): string | undefined => {
	try {
		const parsed: unknown = JSON.parse(payload);
		if (typeof parsed !== "object" || parsed === null) {
			return;
		}
		const input = (parsed as { tool_input?: unknown }).tool_input;
		if (typeof input !== "object" || input === null) {
			return;
		}
		const file = (input as { file_path?: unknown }).file_path;
		return typeof file === "string" && file.length > 0 ? file : undefined;
	} catch {
		// Not JSON: nothing names a file to format.
	}
};

/** The payload with `cwd` set to the checkout Ultracite runs in. */
export const withCwd = (payload: string, cwd: string): string =>
	JSON.stringify({ ...(JSON.parse(payload) as object), cwd });

const checkoutOf = (file: string): string | undefined => {
	const dir = dirname(file);
	if (!existsSync(dir)) {
		return;
	}
	try {
		return findRepoRoot(dir);
	} catch {
		// Not inside a git checkout: Biome has no config to apply.
	}
};

const STDIN = 0;

const main = () => {
	const payload = readFileSync(STDIN, "utf8");
	const file = editedFile(payload);
	const checkout = file ? checkoutOf(file) : undefined;
	if (!checkout) {
		return;
	}
	const result = spawnSync("bunx", ULTRACITE_ARGS, {
		cwd: checkout,
		input: withCwd(payload, checkout),
		stdio: ["pipe", "inherit", "inherit"],
	});
	process.exitCode = result.status ?? 1;
};

if (import.meta.main) {
	main();
}
