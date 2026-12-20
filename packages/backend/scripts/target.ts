import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

export interface Target {
	convexArgs: string[];
	label: string;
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

export function targetFromArgs(args: readonly string[]): Target {
	return resolveTarget(
		args,
		process.env,
		existsSync(ENV_LOCAL) ? parseEnv(readFileSync(ENV_LOCAL, "utf8")) : {}
	);
}

export function catalogueFor(args: readonly string[]): "dev" | "prod" {
	return args.includes("--prod") ? "prod" : "dev";
}
