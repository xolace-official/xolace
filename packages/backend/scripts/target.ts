// Which deployment a content script talks to (#690): badge art, quote
// backgrounds, the Kindling catalogue and the Library. A bare run reaches only
// your own dev (or local) deployment; prod and staging are the release owner's,
// each behind a flag they pass on purpose.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

export interface Target {
	/** Passed to every `convex` CLI call. */
	convexArgs: string[];
	label: string;
	/** Push this checkout's functions first (`convex dev --once`): dev only. */
	pushFunctions: boolean;
}

type Env = Record<string, string | undefined>;

const OWN_DEPLOYMENT = /^(dev|local|anonymous):/;
const ENV_LOCAL = path.join(import.meta.dirname, "../.env.local");

export function resolveTarget(
	args: readonly string[],
	env: Env,
	envLocal: Env
): Target {
	const prod = args.includes("--prod");
	const deployKey = args.includes("--deploy-key");
	if (prod && deployKey) {
		throw new Error("pass one of --prod and --deploy-key");
	}
	if (prod) {
		return { convexArgs: ["--prod"], label: "prod", pushFunctions: false };
	}
	if (deployKey) {
		if (!env.CONVEX_DEPLOY_KEY) {
			throw new Error("--deploy-key needs CONVEX_DEPLOY_KEY set");
		}
		return {
			convexArgs: [],
			label: "the deployment CONVEX_DEPLOY_KEY names",
			pushFunctions: false,
		};
	}
	// The Convex CLI follows a deploy key over CONVEX_DEPLOYMENT, so a key left
	// in the shell would turn a bare run into a staging or prod upload.
	if (env.CONVEX_DEPLOY_KEY) {
		throw new Error(
			"CONVEX_DEPLOY_KEY is set: unset it, or pass --deploy-key to upload to its deployment"
		);
	}
	const deployment = env.CONVEX_DEPLOYMENT ?? envLocal.CONVEX_DEPLOYMENT;
	if (!deployment) {
		throw new Error(
			"no dev deployment: run `bun run setup:worktree --skip-install --convex new` from the repo root first"
		);
	}
	if (!OWN_DEPLOYMENT.test(deployment)) {
		throw new Error(
			`${deployment} is not a dev deployment: pass --prod or --deploy-key to upload there`
		);
	}
	return { convexArgs: [], label: deployment, pushFunctions: true };
}

/** `resolveTarget` with this shell's env and packages/backend/.env.local. */
export function targetFromArgs(args: readonly string[]): Target {
	return resolveTarget(
		args,
		process.env,
		existsSync(ENV_LOCAL) ? parseEnv(readFileSync(ENV_LOCAL, "utf8")) : {}
	);
}

/**
 * Which catalogue tree (Kindling, Library) a run reads by default. Only
 * `--prod` gets the real `prod/` catalogue; your dev deployment and a deploy
 * key (staging, a preview: for testing) get the small `dev/` fixtures. An
 * explicit `--manifest` / `--media` still wins in the script.
 */
export function catalogueFor(args: readonly string[]): "dev" | "prod" {
	return args.includes("--prod") ? "prod" : "dev";
}
