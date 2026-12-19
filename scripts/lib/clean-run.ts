/**
 * `check:changed --clean`: the checks on what would land. A temporary
 * worktree of this branch's last commit, with the base merged in, gets its
 * own install and runs check:changed against the base's tip, then is
 * removed. Uncommitted changes here are not part of it. Slower than a plain
 * run (an install and cold caches): for before a PR, not for iterating.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { git } from "./workspace";

/** Flags the run inside the temporary worktree must not see again. */
const OWN_FLAGS = new Set(["--clean", "--no-cache"]);

/** The check:changed arguments for the temporary run: base pinned, no cache. */
export const innerArgs = (
	argv: readonly string[],
	baseSha: string
): string[] => {
	const kept: string[] = [];
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index] as string;
		if (arg === "--base") {
			index += 1;
		} else if (!OWN_FLAGS.has(arg)) {
			kept.push(arg);
		}
	}
	return ["--base", baseSha, "--no-cache", ...kept];
};

const say = (line: string) => {
	process.stdout.write(`${line}\n`);
};

/** Runs a command quietly; on failure prints the end of its output. */
const quietly = (command: string, args: string[], cwd: string): boolean => {
	const result = spawnSync(command, args, { cwd, encoding: "utf8" });
	if (result.status === 0) {
		return true;
	}
	const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trimEnd();
	say(output.split("\n").slice(-30).join("\n"));
	return false;
};

const short = (sha: string) => sha.slice(0, 9);

/** Merges `baseSha` into the temporary worktree; false on a conflict. */
const mergeBase = (dir: string, baseRef: string, baseSha: string): boolean => {
	const isAncestor =
		spawnSync("git", ["merge-base", "--is-ancestor", baseSha, "HEAD"], {
			cwd: dir,
		}).status === 0;
	if (isAncestor) {
		say(`clean: ${baseRef} is already in this branch; nothing to merge`);
		return true;
	}
	const merged = spawnSync("git", ["merge", "--no-edit", "--quiet", baseSha], {
		cwd: dir,
		encoding: "utf8",
	});
	if (merged.status === 0) {
		say(`clean: merged ${baseRef} (${short(baseSha)}) into a temporary copy`);
		return true;
	}
	const conflicts = git(["diff", "--name-only", "--diff-filter=U"], dir);
	say(
		`clean: merging ${baseRef} stops on a conflict. Merge it into the branch and resolve it first:\n${conflicts}`
	);
	return false;
};

/** Runs the whole clean check; returns the exit code. */
export const runClean = (
	root: string,
	baseRef: string,
	argv: readonly string[]
): number => {
	const baseSha = git(["rev-parse", `${baseRef}^{commit}`], root);
	const head = git(["rev-parse", "HEAD"], root);
	const dirty = git(["status", "--porcelain"], root);
	if (dirty) {
		say(
			`clean: ${dirty.split("\n").length} uncommitted file(s) here are not part of it: it checks commits only`
		);
	}
	const parent = mkdtempSync(join(tmpdir(), "xolace-clean-"));
	const dir = join(parent, basename(root));
	// Ctrl-C reaches the child too; staying alive lets `finally` remove the copy.
	const keepAlive = () => undefined;
	process.on("SIGINT", keepAlive);
	try {
		git(["worktree", "add", "--detach", "--quiet", dir, head], root);
		if (!mergeBase(dir, baseRef, baseSha)) {
			return 1;
		}
		say("clean: bun install --frozen-lockfile");
		if (!quietly("bun", ["install", "--frozen-lockfile"], dir)) {
			say("clean: the install failed in the merged copy");
			return 1;
		}
		const run = spawnSync(
			"bun",
			["scripts/check-changed.ts", ...innerArgs(argv, baseSha)],
			{ cwd: dir, stdio: "inherit" }
		);
		const passed = run.status === 0;
		say(
			`\ncheck:changed --clean ${passed ? "passed" : "FAILED"} (${short(head)} merged with ${baseRef} ${short(baseSha)})`
		);
		return passed ? 0 : 1;
	} finally {
		spawnSync("git", ["worktree", "remove", "--force", dir], { cwd: root });
		rmSync(parent, { force: true, recursive: true });
		process.off("SIGINT", keepAlive);
	}
};
