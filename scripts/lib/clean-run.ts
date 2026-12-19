/**
 * `check:changed --clean`: the checks on what would land. A temporary
 * worktree of this branch's last commit, with the base merged in, gets its
 * own install and runs check:changed against the base's tip, then is
 * removed. A remote base (`origin/dev`) is fetched first, so it is the one a
 * PR merges into. Uncommitted changes here are not part of it. Slower than a
 * plain run (an install and cold caches): for before a PR, not for iterating.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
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

/**
 * The long steps (install, checks) run async, so a stop signal is handled at
 * once: it ends the step's process, and `runClean`'s `finally` removes the copy.
 */
const stop: { active?: ChildProcess; signal?: NodeJS.Signals } = {};

const onStop = (signal: NodeJS.Signals) => {
	stop.signal = signal;
	stop.active?.kill(signal);
};

/** Runs a step; `quiet` keeps its output and prints the end of it on failure. */
const runStep = (
	command: string,
	args: string[],
	cwd: string,
	quiet: boolean
): Promise<boolean> =>
	new Promise((resolve) => {
		const child = spawn(command, args, {
			cwd,
			stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit",
		});
		stop.active = child;
		let output = "";
		child.stdout?.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.stderr?.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.on("error", (error) => {
			output += String(error);
		});
		child.on("close", (code) => {
			stop.active = undefined;
			if (code !== 0 && quiet && !stop.signal) {
				say(output.trimEnd().split("\n").slice(-30).join("\n"));
			}
			resolve(code === 0 && !stop.signal);
		});
	});

const short = (sha: string) => sha.slice(0, 9);

const REMOTE_REF = /^refs\/remotes\/([^/]+)\/(.+)$/;

/** The remote and branch behind a remote-tracking ref, if it is one. */
export const remoteBranchOf = (
	fullName: string
): { branch: string; remote: string } | undefined => {
	const match = REMOTE_REF.exec(fullName);
	return match
		? { branch: match[2] as string, remote: match[1] as string }
		: undefined;
};

/** Fetches a remote base so the merge uses its tip; offline, keeps the local one. */
const refreshBase = (root: string, baseRef: string) => {
	const fullName = spawnSync(
		"git",
		["rev-parse", "--symbolic-full-name", baseRef],
		{ cwd: root, encoding: "utf8" }
	).stdout.trim();
	const remote = remoteBranchOf(fullName);
	if (!remote) {
		return;
	}
	const fetched = spawnSync(
		"git",
		["fetch", "--quiet", remote.remote, remote.branch],
		{ cwd: root, encoding: "utf8" }
	);
	if (fetched.status !== 0) {
		say(
			`clean: could not fetch ${baseRef}; using the local copy, which may be behind:\n${fetched.stderr.trim()}`
		);
	}
};

/** Signals that end a run; each still lets `finally` remove the copy. */
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

const stoppedLine = () =>
	`\ncheck:changed --clean stopped by ${stop.signal}; removed the temporary copy`;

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
export const runClean = async (
	root: string,
	baseRef: string,
	argv: readonly string[]
): Promise<number> => {
	refreshBase(root, baseRef);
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
	stop.signal = undefined;
	for (const signal of STOP_SIGNALS) {
		process.on(signal, onStop);
	}
	try {
		git(["worktree", "add", "--detach", "--quiet", dir, head], root);
		if (!mergeBase(dir, baseRef, baseSha)) {
			return 1;
		}
		say("clean: bun install --frozen-lockfile");
		const installed = await runStep(
			"bun",
			["install", "--frozen-lockfile"],
			dir,
			true
		);
		if (!installed) {
			say(
				stop.signal
					? stoppedLine()
					: "clean: the install failed in the merged copy"
			);
			return 1;
		}
		const passed = await runStep(
			"bun",
			["scripts/check-changed.ts", ...innerArgs(argv, baseSha)],
			dir,
			false
		);
		if (stop.signal) {
			say(stoppedLine());
			return 1;
		}
		say(
			`\ncheck:changed --clean ${passed ? "passed" : "FAILED"} (${short(head)} merged with ${baseRef} ${short(baseSha)})`
		);
		return passed ? 0 : 1;
	} finally {
		spawnSync("git", ["worktree", "remove", "--force", dir], { cwd: root });
		rmSync(parent, { force: true, recursive: true });
		// Drops the entry if the remove failed and rmSync took the folder.
		spawnSync("git", ["worktree", "prune"], { cwd: root });
		for (const signal of STOP_SIGNALS) {
			process.off(signal, onStop);
		}
	}
};
