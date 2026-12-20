import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv, promisify } from "node:util";
import { type Target, targetFromArgs } from "../../../scripts/target";

const BACKEND = path.join(import.meta.dirname, "../../..");
const ENV_LOCAL = path.join(BACKEND, ".env.local");
const execFileAsync = promisify(execFile);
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

type ConvexCli = (args: string[]) => string;
const convexCli: ConvexCli = (args) =>
	execFileSync("npx", ["convex", ...args], { cwd: BACKEND, encoding: "utf8" });

const errorText = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

export function finish(target: Target, cli: ConvexCli = convexCli): void {
	const name = "MEMORY_EVAL_ENABLED";
	try {
		cli(["env", "remove", name, ...target.convexArgs]);
	} catch (removeError) {
		const command = ["npx convex env remove", name, ...target.convexArgs];
		const byHand = `Switch it off with \`${command.join(" ")}\` in packages/backend`;
		let value: string;
		try {
			value = cli(["env", "get", name, ...target.convexArgs]).trim();
		} catch (getError) {
			throw new Error(
				`${name} may still be on ${target.label}: removing it failed (${errorText(removeError)}) and so did reading it back (${errorText(getError)}). ${byHand}.`,
				{ cause: getError }
			);
		}
		if (value) {
			throw new Error(
				`${name} is still on ${target.label}: removing it failed (${errorText(removeError)}). ${byHand}.`,
				{ cause: removeError }
			);
		}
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

export async function pool<T, R>(
	items: T[],
	limit: number,
	work: (item: T) => Promise<R>
): Promise<R[]> {
	const out = new Array<R>(items.length);
	let next = 0;
	let failure: { error: unknown } | undefined;
	const lane = async () => {
		while (!failure && next < items.length) {
			const i = next;
			next += 1;
			try {
				out[i] = await work(items[i] as T);
			} catch (error) {
				failure ??= { error };
			}
		}
	};
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, lane)
	);
	if (failure) {
		throw failure.error;
	}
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

export interface SavedRuns<T, C = unknown> {
	commit: string;
	personas: number;
	runs: { cards?: C[]; personas: T[]; run: string }[];
}

export function resumable<T, C>(
	saved: SavedRuns<T, C>,
	at: { commit: string; personas: number; runs: number }
): SavedRuns<T, C>["runs"] {
	if (saved.commit !== at.commit) {
		throw new Error(
			`MEMORY_EVAL_RESUME was saved at ${saved.commit}, not ${at.commit}: start over`
		);
	}
	if (saved.personas !== at.personas) {
		throw new Error(
			`MEMORY_EVAL_RESUME covers ${saved.personas} personas, not ${at.personas}: start over`
		);
	}
	if (saved.runs.length >= at.runs) {
		throw new Error(
			`MEMORY_EVAL_RESUME already has ${saved.runs.length} runs of ${at.runs}: nothing to resume`
		);
	}
	return saved.runs;
}
