/**
 * The Convex half of `setup:worktree`: give a worktree its own dev deployment
 * (`--convex new|<ref>`), copy env vars into it from another dev deployment
 * (`--convex-env-from`), and point the apps' env files at it.
 *
 * Every deployment this touches is checked first: it must be a dev deployment,
 * and never the main worktree's. Env values pass from one CLI call to the next
 * through a pipe; they are never printed or written to disk.
 */
import { spawnSync } from "node:child_process";
import {
	existsSync,
	lstatSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

export const BACKEND_DIR = "packages/backend";
export const DEFAULT_EXPIRATION = "in 14 days";

/** What `.env.local` says after the Convex CLI selects a deployment. */
export interface DeploymentFacts {
	name: string;
	project?: string;
	siteUrl?: string;
	team?: string;
	type: string;
	url?: string;
}

// ---------------------------------------------------------------------------
// Pure parts (unit-tested in convex-worktree.test.ts)
// ---------------------------------------------------------------------------

const DEPLOYMENT_LINE = /^\s*CONVEX_DEPLOYMENT\s*=\s*([a-z-]+):([a-z0-9-]+)/m;
// The CLI writes it after CONVEX_DEPLOYMENT on the same line.
const TEAM_PROJECT = /#\s*team:\s*([\w-]+),\s*project:\s*([\w-]+)/;
const SITE_URL_LINE =
	/^\s*(?:export\s+)?[A-Z0-9_]*CONVEX_SITE_URL\s*=\s*(\S+)/m;
const URL_LINE = /^\s*(?:export\s+)?[A-Z0-9_]*CONVEX_URL\s*=\s*(\S+)/m;
const QUOTES = /^["']|["']$/g;

const unquote = (value: string | undefined): string | undefined =>
	value?.replace(QUOTES, "");

/** Reads the deployment a Convex CLI `.env.local` points at. */
export const parseConvexEnvLocal = (
	content: string
): DeploymentFacts | undefined => {
	const deployment = DEPLOYMENT_LINE.exec(content);
	if (!(deployment?.[1] && deployment[2])) {
		return;
	}
	const teamProject = TEAM_PROJECT.exec(content);
	return {
		name: deployment[2],
		project: teamProject?.[2],
		siteUrl: unquote(SITE_URL_LINE.exec(content)?.[1]),
		team: teamProject?.[1],
		type: deployment[1],
		url: unquote(URL_LINE.exec(content)?.[1]),
	};
};

const SLUG_INVALID = /[^a-z0-9-]+/g;
const SLUG_EDGES = /^-+|-+$/g;
const MAX_SLUG = 40;

/** `dev/<worktree folder>`, e.g. `.claude/worktrees/Pieces Offline` -> `dev/pieces-offline`. */
export const deploymentRefFor = (worktreePath: string): string => {
	const slug = basename(worktreePath)
		.toLowerCase()
		.replace(SLUG_INVALID, "-")
		.slice(0, MAX_SLUG)
		.replace(SLUG_EDGES, "");
	return `dev/${slug || "worktree"}`;
};

/**
 * A project-relative ref (`dev/x`) needs the team and project to resolve
 * outside the repo; a bare deployment name or a qualified ref does not.
 */
export const qualifyRef = (
	ref: string,
	scope: { project?: string; team?: string } | undefined
): string =>
	ref.includes("/") && !ref.includes(":") && scope?.team && scope.project
		? `${scope.team}:${scope.project}:${ref}`
		: ref;

/** Why a deployment may not be used, or undefined when it may. */
export const refuseDeployment = (
	role: "env source" | "target",
	facts: DeploymentFacts,
	mainName: string | undefined
): string | undefined => {
	if (facts.type !== "dev") {
		return `the ${role} ${facts.name} is a ${facts.type} deployment; only dev deployments are allowed`;
	}
	if (role === "target" && facts.name === mainName) {
		return `${facts.name} is the main worktree's deployment; each worktree needs its own`;
	}
};

const ENV_LINE_KEY = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;

/** The variable names in a `.env`-format text (values are never returned). */
export const envNames = (content: string): string[] =>
	content
		.split("\n")
		.map((line) => ENV_LINE_KEY.exec(line)?.[1])
		.filter((name): name is string => Boolean(name));

const URL_KEY_LINE =
	/^(\s*(?:export\s+)?)([A-Z0-9_]*CONVEX_(?:SITE_)?URL)(\s*=\s*).*$/gm;

/**
 * Sets every `*CONVEX_URL` / `*CONVEX_SITE_URL` line to the deployment's URLs
 * and leaves every other line alone. Returns the keys it set.
 */
export const rewriteConvexUrls = (
	content: string,
	urls: { siteUrl: string; url: string }
): { content: string; keys: string[] } => {
	const keys: string[] = [];
	const next = content.replace(
		URL_KEY_LINE,
		(_line, prefix: string, key: string, equals: string) => {
			keys.push(key);
			const value = key.endsWith("CONVEX_SITE_URL") ? urls.siteUrl : urls.url;
			return `${prefix}${key}${equals}${value}`;
		}
	);
	return { content: next, keys };
};

// ---------------------------------------------------------------------------
// Side effects
// ---------------------------------------------------------------------------

const log = (message: string) => {
	process.stdout.write(`${message}\n`);
};

const CLI_TIMEOUT_MS = 120_000;

const convexBin = (root: string): string =>
	join(root, BACKEND_DIR, "node_modules", ".bin", "convex");

/**
 * Selects `ref` inside a throwaway folder and reads what the CLI wrote there,
 * so nothing in any checkout changes and nothing runs against the deployment.
 */
export const probeDeployment = (root: string, ref: string): DeploymentFacts => {
	const dir = mkdtempSync(join(tmpdir(), "xolace-convex-probe-"));
	try {
		writeFileSync(join(dir, "package.json"), '{"private":true}\n');
		const result = spawnSync(convexBin(root), ["deployment", "select", ref], {
			cwd: dir,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
			timeout: CLI_TIMEOUT_MS,
		});
		const envFile = join(dir, ".env.local");
		const facts =
			result.status === 0 && existsSync(envFile)
				? parseConvexEnvLocal(readFileSync(envFile, "utf8"))
				: undefined;
		if (!facts) {
			throw new Error(
				`could not resolve Convex deployment "${ref}": ${result.stderr.trim() || "unknown error"}`
			);
		}
		return facts;
	} finally {
		rmSync(dir, { force: true, recursive: true });
	}
};

const readBackendEnv = (root: string): DeploymentFacts | undefined => {
	const file = join(root, BACKEND_DIR, ".env.local");
	return existsSync(file)
		? parseConvexEnvLocal(readFileSync(file, "utf8"))
		: undefined;
};

const runConvex = (root: string, args: string[]) => {
	log(`$ convex ${args.join(" ")}`);
	const result = spawnSync(convexBin(root), args, {
		cwd: join(root, BACKEND_DIR),
		stdio: "inherit",
		timeout: CLI_TIMEOUT_MS,
	});
	if (result.status !== 0) {
		throw new Error(`convex ${args.slice(0, 2).join(" ")} failed`);
	}
};

export type ConvexRequest = { kind: "new" } | { kind: "select"; ref: string };

export interface ConvexOptions {
	envFrom?: string;
	expiration: string;
	request?: ConvexRequest;
}

/** Creates or selects this worktree's deployment; returns what it points at. */
const ensureDeployment = (
	root: string,
	request: ConvexRequest,
	expiration: string,
	main: DeploymentFacts | undefined
): DeploymentFacts => {
	const current = readBackendEnv(root);
	if (request.kind === "new" && current) {
		log(
			`convex: this worktree already uses ${current.type}:${current.name}; not creating another`
		);
		return current;
	}
	const ref =
		request.kind === "new"
			? qualifyRef(deploymentRefFor(root), main)
			: qualifyRef(request.ref, main);
	if (request.kind === "select") {
		const facts = probeDeployment(root, ref);
		const refusal = refuseDeployment("target", facts, main?.name);
		if (refusal) {
			throw new Error(refusal);
		}
		runConvex(root, ["deployment", "select", ref]);
	} else {
		if (!ref.includes(":")) {
			throw new Error(
				"cannot tell which Convex team and project to create the deployment in: the main worktree's packages/backend/.env.local names no deployment the CLI can resolve. Pass a full ref instead: --convex <team>:<project>:dev/<name>"
			);
		}
		runConvex(root, [
			"deployment",
			"create",
			ref,
			"--type",
			"dev",
			"--select",
			"--expiration",
			expiration,
		]);
	}
	const selected = readBackendEnv(root);
	if (!selected) {
		throw new Error("the Convex CLI did not write packages/backend/.env.local");
	}
	const refusal = refuseDeployment("target", selected, main?.name);
	if (refusal) {
		throw new Error(refusal);
	}
	return selected;
};

/** Pipes `env list` of the source into `env set` of the target. Values stay in the pipe. */
const copyEnv = (
	root: string,
	sourceRef: string,
	target: DeploymentFacts,
	main: DeploymentFacts | undefined
) => {
	const source = probeDeployment(root, qualifyRef(sourceRef, main));
	const refusal = refuseDeployment("env source", source, main?.name);
	if (refusal) {
		throw new Error(refusal);
	}
	if (source.name === target.name) {
		throw new Error(
			"the env source and this worktree's deployment are the same"
		);
	}
	const list = spawnSync(
		convexBin(root),
		["env", "list", "--include-values", "--deployment", source.name],
		{ cwd: join(root, BACKEND_DIR), encoding: "utf8", timeout: CLI_TIMEOUT_MS }
	);
	if (list.status !== 0) {
		throw new Error(`convex env list on ${source.name} failed`);
	}
	const names = envNames(list.stdout);
	if (names.length === 0) {
		log(`convex: ${source.name} has no env vars to copy`);
		return;
	}
	const set = spawnSync(
		convexBin(root),
		["env", "set", "--force", "--deployment", target.name],
		{
			cwd: join(root, BACKEND_DIR),
			encoding: "utf8",
			input: list.stdout,
			timeout: CLI_TIMEOUT_MS,
		}
	);
	if (set.status !== 0) {
		// Its output can quote values, so it stays hidden.
		throw new Error(
			`convex env set on ${target.name} failed (output hidden: it may contain values)`
		);
	}
	log(
		`convex: copied ${names.length} env var(s) from ${source.name} to ${target.name}: ${names.join(", ")}`
	);
};

const isSymlink = (path: string): boolean => {
	try {
		return lstatSync(path).isSymbolicLink();
	} catch {
		return false;
	}
};

/**
 * Points every app env file's Convex URL lines at this worktree's deployment.
 * A linked file becomes a copy first, so the main worktree's file is untouched.
 */
export const pointEnvFilesAt = (
	root: string,
	files: readonly string[],
	target: DeploymentFacts
) => {
	if (!(target.url && target.siteUrl)) {
		log(
			"env: packages/backend/.env.local has no Convex URLs; app env files left as they are"
		);
		return;
	}
	const urls = { siteUrl: target.siteUrl, url: target.url };
	for (const file of files) {
		const path = join(root, file);
		if (file === `${BACKEND_DIR}/.env.local` || !existsSync(path)) {
			continue;
		}
		const before = readFileSync(path, "utf8");
		const { content, keys } = rewriteConvexUrls(before, urls);
		if (keys.length === 0 || content === before) {
			continue;
		}
		const wasLink = isSymlink(path);
		if (wasLink) {
			rmSync(path);
		}
		writeFileSync(path, content, { mode: 0o600 });
		log(
			`env: ${wasLink ? "copied" : "updated"} ${file}: ${keys.join(", ")} -> ${target.name}`
		);
	}
};

/** Runs the Convex steps for a non-main worktree. */
export const setupConvex = (
	root: string,
	mainRoot: string,
	envFiles: readonly string[],
	options: ConvexOptions
) => {
	if (!(options.request || options.envFrom)) {
		// No flags: no Convex calls. Still point the apps at a deployment this
		// worktree already has (one made by `convex dev --configure`, say).
		const own = readBackendEnv(root);
		if (own) {
			pointEnvFilesAt(root, envFiles, own);
		}
		return;
	}
	const mainEnv = readBackendEnv(mainRoot);
	// The main file rarely names its team/project; the CLI resolves a bare name.
	const main =
		mainEnv && !(mainEnv.team && mainEnv.project)
			? { ...mainEnv, ...probeDeployment(root, mainEnv.name) }
			: mainEnv;
	const target = options.request
		? ensureDeployment(root, options.request, options.expiration, main)
		: readBackendEnv(root);
	if (options.envFrom) {
		if (!target) {
			throw new Error(
				"--convex-env-from needs this worktree's own deployment: add --convex new"
			);
		}
		copyEnv(root, options.envFrom, target, main);
	}
	if (target) {
		pointEnvFilesAt(root, envFiles, target);
	}
};
