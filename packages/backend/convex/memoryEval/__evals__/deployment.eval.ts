/**
 * The memory eval reaches a deployment only through the Convex CLI, and only
 * your own: `scripts/target.ts` refuses a deploy key in the shell and any
 * deployment that isn't dev, local or anonymous (#1074), and this file
 * refuses a shell CONVEX_DEPLOYMENT that differs from this checkout's
 * `.env.local`, which could name someone else's dev deployment. There is no
 * flag to point it at staging or prod.
 */
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv, promisify } from "node:util";
import { type Target, targetFromArgs } from "../../../scripts/target";

const BACKEND = path.join(import.meta.dirname, "../../..");
const ENV_LOCAL = path.join(BACKEND, ".env.local");
const execFileAsync = promisify(execFile);
/** A persona's full answers come back as one JSON document. */
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

export function ownDeployment(): Target {
	const shell = process.env.CONVEX_DEPLOYMENT;
	const own = existsSync(ENV_LOCAL)
		? parseEnv(readFileSync(ENV_LOCAL, "utf8")).CONVEX_DEPLOYMENT
		: undefined;
	if (shell && shell !== own) {
		throw new Error(
			`CONVEX_DEPLOYMENT=${shell} in the shell is not this checkout's deployment (${own ?? "none"}): unset it`
		);
	}
	return targetFromArgs([]);
}

/**
 * Push this checkout's functions and switch the eval on, both on your own
 * deployment. MEMORY_EVAL_SKIP_PUSH=1 is for a local backend that a running
 * `convex dev` already pushed (the memory gate): a second `convex dev` would
 * refuse the port it holds.
 */
export function prepare(target: Target): void {
	const opts = { cwd: BACKEND, stdio: "inherit" } as const;
	if (target.pushFunctions && process.env.MEMORY_EVAL_SKIP_PUSH !== "1") {
		execFileSync(
			"npx",
			["convex", "dev", "--once", ...target.convexArgs],
			opts
		);
	}
	execFileSync(
		"npx",
		["convex", "env", "set", "MEMORY_EVAL_ENABLED", "1", ...target.convexArgs],
		opts
	);
}

/** Switches the eval off again, so the gated functions refuse between runs. */
export function finish(target: Target): void {
	try {
		execFileSync(
			"npx",
			["convex", "env", "remove", "MEMORY_EVAL_ENABLED", ...target.convexArgs],
			{ cwd: BACKEND, stdio: "inherit" }
		);
	} catch {
		// Never set (the run stopped first) or already gone: off either way.
	}
}

export async function convexRun<T>(
	target: Target,
	fn: string,
	args: unknown
): Promise<T> {
	const { stdout } = await execFileAsync(
		"npx",
		["convex", "run", fn, JSON.stringify(args), ...target.convexArgs],
		{ cwd: BACKEND, maxBuffer: MAX_OUTPUT_BYTES }
	);
	return (stdout.trim() ? JSON.parse(stdout) : null) as T;
}

/** Runs `work` over `items`, at most `limit` at once, keeping order. */
export async function pool<T, R>(
	items: T[],
	limit: number,
	work: (item: T) => Promise<R>
): Promise<R[]> {
	const out = new Array<R>(items.length);
	let next = 0;
	const lane = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await work(items[i] as T);
		}
	};
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, lane)
	);
	return out;
}

export function commit(): string {
	try {
		return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
			cwd: BACKEND,
			encoding: "utf8",
		}).trim();
	} catch {
		return "unknown";
	}
}
