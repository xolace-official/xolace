/**
 * Remembers the last passing check:changed run, keyed by everything that run
 * checked: the base commit, the diff from it (committed, staged, unstaged),
 * the untracked files' contents and the run's options. Re-running with none
 * of that changed answers from here instead of spending another half minute.
 *
 * It cannot see what lives outside the diff (node_modules, .env files, a
 * Convex deployment's state): `--no-cache` runs everything again.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { STATE_DIR } from "./workspace";

export const PASS_CACHE_FILE = `${STATE_DIR}/check-changed-pass.json`;

export interface CachedPass {
	/** When the passing run finished, ISO 8601. */
	at: string;
	key: string;
	/** The run's summary lines, printed again on a hit. */
	summary: string[];
}

/** Whole-branch diffs pass the default 1 MiB spawnSync buffer. */
const MAX_DIFF_BYTES = 512 * 1024 * 1024;

const gitBytes = (args: string[], cwd: string): Buffer => {
	const result = spawnSync("git", args, { cwd, maxBuffer: MAX_DIFF_BYTES });
	if (result.status !== 0) {
		throw new Error(
			`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`
		);
	}
	return result.stdout;
};

/**
 * The cache key for a run against `baseSha` with these `options` (flags and
 * anything else that changes what the run does, such as whether codegen can
 * reach a deployment).
 */
export const passKey = (
	root: string,
	baseSha: string,
	untracked: readonly string[],
	options: readonly string[]
): string => {
	const hash = createHash("sha256");
	hash.update(`base ${baseSha}\0`);
	for (const option of options) {
		hash.update(`option ${option}\0`);
	}
	hash.update(gitBytes(["diff", "--binary", baseSha], root));
	for (const file of [...untracked].sort()) {
		const path = join(root, file);
		hash.update(`\0untracked ${file}\0`);
		if (existsSync(path)) {
			hash.update(readFileSync(path));
		}
	}
	return hash.digest("hex");
};

/** The stored pass, if its key matches; anything unreadable is a miss. */
export const readPass = (root: string, key: string): CachedPass | undefined => {
	const file = join(root, PASS_CACHE_FILE);
	if (!existsSync(file)) {
		return undefined;
	}
	let entry: CachedPass;
	try {
		entry = JSON.parse(readFileSync(file, "utf8")) as CachedPass;
	} catch {
		// A torn or hand-edited file: run the checks again.
		return undefined;
	}
	return entry.key === key ? entry : undefined;
};

export const writePass = (root: string, entry: CachedPass): void => {
	const file = join(root, PASS_CACHE_FILE);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(entry, null, "\t")}\n`);
};
