/**
 * The Convex half of `setup:worktree`: give a worktree its own dev deployment
 * (`--convex new|<ref>`), copy env vars into it from another dev deployment
 * (`--convex-env-from`, by default the main worktree's deployment), and point
 * the apps' env files at it.
 *
 * Every deployment this touches is checked first: it must be a dev deployment,
 * and a target must not be one another worktree on this machine uses (main's
 * included). Env vars are copied only into a deployment this worktree created.
 * Env values pass from one CLI call to the next through a pipe; they are never
 * printed or written to disk.
 */
import { type SpawnSyncReturns, spawnSync } from "node:child_process";
import {
	existsSync,
	lstatSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

import { fnv1a, git, STATE_DIR } from "./workspace";

export const BACKEND_DIR = "packages/backend";
/** The most `convex deployment create` accepts: "expiresAt cannot be more than 5 days in the future". */
export const DEFAULT_EXPIRATION = "in 5 days";

/** `--convex-env-from none`: copy no env vars, not even the default ones. */
export const NO_ENV_SOURCE = "none";

/** The deployment this worktree created with `--convex new`. */
export const CREATED_DEPLOYMENT_FILE = `${STATE_DIR}/convex-deployment`;

/**
 * Never copied by `--convex-env-from`. TELEGRAM_BOT_TOKEN belongs to one
 * deployment (packages/backend/AGENTS.md); without EMAIL_TEST_MODE a worktree
 * stays in email test mode.
 */
export const EXCLUDED_ENV = ["TELEGRAM_BOT_TOKEN", "EMAIL_TEST_MODE"] as const;

/** Paid speech, music and talk: a full reflection makes real audio when these are set. */
const VOICE_ENV_PREFIX = "ELEVENLABS_";

export type ConvexRequest = { kind: "new" } | { kind: "select"; ref: string };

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
const HASH_HEX = 6;
const HEX = 16;

/**
 * `dev/<worktree folder>-<path hash>`, e.g. `dev/pieces-offline-3fa9c1`. The
 * hash keeps same-named worktrees (yours or a teammate's) apart in the project.
 */
export const deploymentRefFor = (worktreePath: string): string => {
	const slug = basename(worktreePath)
		.toLowerCase()
		.replace(SLUG_INVALID, "-")
		.slice(0, MAX_SLUG)
		.replace(SLUG_EDGES, "");
	const hash = fnv1a(worktreePath)
		.toString(HEX)
		.padStart(HASH_HEX, "0")
		.slice(0, HASH_HEX);
	return `dev/${slug || "worktree"}-${hash}`;
};

/** `dev/x` needs a team and project to resolve outside the repo. */
export const isProjectRelative = (ref: string): boolean =>
	ref.includes("/") && !ref.includes(":");

/**
 * A project-relative ref (`dev/x`) needs the team and project to resolve
 * outside the repo; a bare deployment name or a qualified ref does not.
 */
export const qualifyRef = (
	ref: string,
	scope: { project?: string; team?: string } | undefined
): string =>
	isProjectRelative(ref) && scope?.team && scope.project
		? `${scope.team}:${scope.project}:${ref}`
		: ref;

/**
 * Why a deployment may not be used, or undefined when it may. `taken` maps
 * the deployments other worktrees on this machine use to those worktrees.
 */
export const refuseDeployment = (
	role: "env source" | "target",
	facts: DeploymentFacts,
	taken: ReadonlyMap<string, string>
): string | undefined => {
	if (facts.type !== "dev") {
		return `the ${role} ${facts.name} is a ${facts.type} deployment; only dev deployments are allowed`;
	}
	const owner = taken.get(facts.name);
	if (role === "target" && owner) {
		return `${facts.name} is used by another worktree (${owner}); each worktree needs its own`;
	}
};

const NAME_LINE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The names from `convex env list --names-only`, one per line. */
export const parseNames = (output: string): string[] =>
	output
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => NAME_LINE.test(line));

const escapeRegExp = (text: string): string =>
	text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Which env var names `--convex-env-from` copies, and which it leaves out and why. */
export const splitEnvNames = (names: readonly string[], withVoice: boolean) => {
	const isExcluded = (name: string) =>
		(EXCLUDED_ENV as readonly string[]).includes(name);
	const isVoice = (name: string) =>
		!withVoice && name.startsWith(VOICE_ENV_PREFIX);
	return {
		copied: names.filter((name) => !(isExcluded(name) || isVoice(name))),
		excluded: names.filter(isExcluded),
		voice: names.filter(isVoice),
	};
};

/** A value the CLI writes across lines: `'...` with no closing quote yet. */
const opensMultiLine = (value: string): boolean =>
	value.startsWith("'") && !value.slice(1).includes("'");

/**
 * Removes the entries for `drop` from `env list --include-values` output.
 * The CLI writes a multi-line value raw inside single quotes, with no `'` in
 * it, so the lines up to the closing quote belong to the entry that opened it.
 * Outside such a value, an entry starts only at one of the known `names`.
 */
export const dropEnvEntries = (
	content: string,
	names: readonly string[],
	drop: readonly string[]
): string => {
	if (names.length === 0) {
		return content;
	}
	const start = new RegExp(
		`^(?:export\\s+)?(${names.map(escapeRegExp).join("|")})\\s*=\\s*(.*)$`
	);
	const dropped = new Set(drop);
	let keep = true;
	let inValue = false;
	const kept: string[] = [];
	for (const line of content.split("\n")) {
		if (inValue) {
			inValue = !line.includes("'");
		} else {
			const match = start.exec(line);
			if (match?.[1]) {
				keep = !dropped.has(match[1]);
				inValue = opensMultiLine(match[2] ?? "");
			}
		}
		if (keep) {
			kept.push(line);
		}
	}
	return kept.join("\n");
};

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

/** Where `--convex-env-from` copies env vars from, or why nothing is copied. */
export type EnvSource =
	| { kind: "explicit"; ref: string }
	| { kind: "default"; ref: string }
	| { kind: "skip"; reason?: string };

/**
 * An explicit `--convex-env-from <deployment>` wins and `none` opts out.
 * Otherwise a `--convex` run defaults to the main worktree's dev deployment
 * (its `packages/backend/.env.local`), so a new deployment gets the env vars
 * `convex codegen` needs (the Clerk ones `auth.config.ts` reads).
 */
export const resolveEnvSource = (
	envFrom: string | undefined,
	request: ConvexRequest | undefined,
	mainEnv: DeploymentFacts | undefined
): EnvSource => {
	if (envFrom === NO_ENV_SOURCE) {
		return {
			kind: "skip",
			reason: `--convex-env-from ${NO_ENV_SOURCE}: copying no env vars`,
		};
	}
	if (envFrom) {
		return { kind: "explicit", ref: envFrom };
	}
	if (!request) {
		return { kind: "skip" };
	}
	if (!mainEnv) {
		return {
			kind: "skip",
			reason:
				"the main worktree's packages/backend/.env.local names no deployment to copy env vars from; pass --convex-env-from <dev deployment>",
		};
	}
	if (mainEnv.type !== "dev") {
		return {
			kind: "skip",
			reason: `the main worktree uses ${mainEnv.type}:${mainEnv.name}, not a dev deployment; not copying its env vars. Pass --convex-env-from <dev deployment>`,
		};
	}
	return { kind: "default", ref: mainEnv.name };
};

export type EnvCopyDecision = { copy: true } | { copy: false; reason: string };

/**
 * Whether to copy into `target`. Only into a deployment this worktree created:
 * an explicit source throws otherwise, the default one just skips. The default
 * also skips a target that already has env vars, so a re-run never overwrites
 * values set by hand, while a deployment left empty (an earlier bare
 * `--convex new`) still gets filled.
 */
export const decideEnvCopy = (
	source: Extract<EnvSource, { ref: string }>,
	target: string,
	createdHere: boolean,
	targetEnvNames: () => readonly string[]
): EnvCopyDecision => {
	if (!createdHere) {
		const why = `--convex-env-from copies only into a deployment this worktree created with --convex new (${CREATED_DEPLOYMENT_FILE}); ${target} may be shared`;
		if (source.kind === "explicit") {
			throw new Error(why);
		}
		return { copy: false, reason: why };
	}
	if (source.kind === "default") {
		const existing = targetEnvNames().length;
		if (existing > 0) {
			return {
				copy: false,
				reason: `${target} already has ${existing} env var(s); not copying from ${source.ref}. Pass --convex-env-from ${source.ref} to copy over them`,
			};
		}
	}
	return { copy: true };
};

// ---------------------------------------------------------------------------
// Side effects
// ---------------------------------------------------------------------------

const log = (message: string) => {
	process.stdout.write(`${message}\n`);
};

const CLI_TIMEOUT_MS = 120_000;
/** App env files hold API keys: owner read/write only. */
const ENV_FILE_MODE = 0o600;

const convexBin = (root: string): string =>
	join(root, BACKEND_DIR, "node_modules", ".bin", "convex");

/** Why a CLI call failed. `stderr` is null when the process never started. */
const failureDetail = (result: SpawnSyncReturns<string | Buffer>): string =>
	result.error?.message ??
	(result.stderr?.toString().trim() || `exit code ${result.status}`);

const assertConvexCli = (root: string) => {
	if (!existsSync(convexBin(root))) {
		throw new Error(
			`no Convex CLI at ${BACKEND_DIR}/node_modules/.bin/convex: run setup:worktree without --skip-install first`
		);
	}
};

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
				`could not resolve Convex deployment "${ref}": ${failureDetail(result)}`
			);
		}
		return facts;
	} finally {
		rmSync(dir, { force: true, recursive: true });
	}
};

/** The deployment a checkout's backend `.env.local` points at, if any. */
export const readBackendEnv = (root: string): DeploymentFacts | undefined => {
	const file = join(root, BACKEND_DIR, ".env.local");
	return existsSync(file)
		? parseConvexEnvLocal(readFileSync(file, "utf8"))
		: undefined;
};

/** Deployments the other worktrees of this repo use, name -> worktree path. */
const otherWorktreeDeployments = (root: string): Map<string, string> => {
	const taken = new Map<string, string>();
	const porcelain = git(["worktree", "list", "--porcelain"], root);
	for (const line of porcelain.split("\n")) {
		if (!line.startsWith("worktree ")) {
			continue;
		}
		const path = line.slice("worktree ".length).trim();
		const name =
			resolve(path) === resolve(root) ? undefined : readBackendEnv(path)?.name;
		if (name) {
			taken.set(name, path);
		}
	}
	return taken;
};

const readCreated = (root: string): string | undefined => {
	const file = join(root, CREATED_DEPLOYMENT_FILE);
	return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined;
};

const runConvex = (root: string, args: string[], hint = "") => {
	log(`$ convex ${args.join(" ")}`);
	const result = spawnSync(convexBin(root), args, {
		cwd: join(root, BACKEND_DIR),
		stdio: "inherit",
		timeout: CLI_TIMEOUT_MS,
	});
	if (result.status !== 0) {
		const command = args.slice(0, 2).join(" ");
		throw new Error(
			`convex ${command} failed (${failureDetail(result)})${hint}`
		);
	}
};

export interface ConvexOptions {
	envFrom?: string;
	expiration: string;
	request?: ConvexRequest;
	/** Copy the ElevenLabs keys too (`--with-voice`). */
	withVoice: boolean;
}

interface Context {
	root: string;
	/** Team and project for project-relative refs, probed only when needed. */
	scope: () => DeploymentFacts | undefined;
	taken: ReadonlyMap<string, string>;
}

const refuse = (
	role: "env source" | "target",
	facts: DeploymentFacts,
	ctx: Context
) => {
	const refusal = refuseDeployment(role, facts, ctx.taken);
	if (refusal) {
		throw new Error(refusal);
	}
};

/** The worktree's current deployment, or undefined when it no longer exists (expired). */
const liveCurrent = (ctx: Context): DeploymentFacts | undefined => {
	const current = readBackendEnv(ctx.root);
	if (!current) {
		return;
	}
	try {
		return { ...current, ...probeDeployment(ctx.root, current.name) };
	} catch {
		log(
			`convex: ${current.type}:${current.name} no longer resolves (expired?); creating a new one`
		);
	}
};

const createDeployment = (ctx: Context, expiration: string) => {
	const ref = qualifyRef(deploymentRefFor(ctx.root), ctx.scope());
	if (!ref.includes(":")) {
		throw new Error(
			"cannot tell which Convex team and project to create the deployment in: the main worktree's packages/backend/.env.local names no deployment the CLI can resolve. Pass a full ref instead: --convex <team>:<project>:dev/<name>"
		);
	}
	runConvex(
		ctx.root,
		[
			"deployment",
			"create",
			ref,
			"--type",
			"dev",
			"--select",
			"--expiration",
			expiration,
		],
		`. If ${ref} already exists, select it with --convex ${ref}`
	);
	const created = readBackendEnv(ctx.root);
	if (created) {
		writeFileSync(join(ctx.root, CREATED_DEPLOYMENT_FILE), `${created.name}\n`);
	}
};

/** Creates or selects this worktree's deployment; returns what it points at. */
const ensureDeployment = (
	ctx: Context,
	request: ConvexRequest,
	expiration: string
): DeploymentFacts => {
	if (request.kind === "new") {
		const current = liveCurrent(ctx);
		if (current) {
			refuse("target", current, ctx);
			log(
				`convex: this worktree already uses ${current.type}:${current.name}; not creating another`
			);
			return current;
		}
		createDeployment(ctx, expiration);
	} else {
		const owner = ctx.taken.get(request.ref);
		if (owner) {
			// Known locally: refuse before any network call.
			throw new Error(
				`${request.ref} is used by another worktree (${owner}); each worktree needs its own`
			);
		}
		const ref = qualifyRef(
			request.ref,
			isProjectRelative(request.ref) ? ctx.scope() : undefined
		);
		refuse("target", probeDeployment(ctx.root, ref), ctx);
		runConvex(ctx.root, ["deployment", "select", ref]);
	}
	const selected = readBackendEnv(ctx.root);
	if (!selected) {
		throw new Error("the Convex CLI did not write packages/backend/.env.local");
	}
	refuse("target", selected, ctx);
	if (request.kind === "select" && readCreated(ctx.root) !== selected.name) {
		log(
			`convex: ${selected.name} was not created by this worktree; make sure nothing else runs \`convex dev\` against it`
		);
	}
	return selected;
};

const envList = (root: string, deployment: string, flag: string): string => {
	const result = spawnSync(
		convexBin(root),
		["env", "list", flag, "--deployment", deployment],
		{ cwd: join(root, BACKEND_DIR), encoding: "utf8", timeout: CLI_TIMEOUT_MS }
	);
	if (result.status !== 0) {
		// Hidden for --include-values: the output carries values.
		throw new Error(`convex env list on ${deployment} failed`);
	}
	return result.stdout;
};

/** Pipes `env list` of the source into `env set` of the target. Values stay in the pipe. */
const copyEnv = (
	ctx: Context,
	sourceSpec: Extract<EnvSource, { ref: string }>,
	target: DeploymentFacts,
	withVoice: boolean
) => {
	const decision = decideEnvCopy(
		sourceSpec,
		target.name,
		readCreated(ctx.root) === target.name,
		() => parseNames(envList(ctx.root, target.name, "--names-only"))
	);
	if (!decision.copy) {
		log(`convex: ${decision.reason}`);
		return;
	}
	const sourceRef = sourceSpec.ref;
	const source = probeDeployment(
		ctx.root,
		qualifyRef(
			sourceRef,
			isProjectRelative(sourceRef) ? ctx.scope() : undefined
		)
	);
	refuse("env source", source, ctx);
	if (source.name === target.name) {
		throw new Error(
			"the env source and this worktree's deployment are the same"
		);
	}
	// Names come from their own call: the values stream is never parsed for display.
	const names = parseNames(envList(ctx.root, source.name, "--names-only"));
	const { copied, excluded, voice } = splitEnvNames(names, withVoice);
	if (copied.length === 0) {
		log(`convex: ${source.name} has no env vars to copy`);
		return;
	}
	const values = envList(ctx.root, source.name, "--include-values");
	const set = spawnSync(
		convexBin(ctx.root),
		["env", "set", "--force", "--deployment", target.name],
		{
			cwd: join(ctx.root, BACKEND_DIR),
			encoding: "utf8",
			input: dropEnvEntries(values, names, [...excluded, ...voice]),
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
		`convex: copied ${copied.length} env var(s) from ${source.name} to ${target.name}: ${copied.join(", ")}`
	);
	if (excluded.length > 0) {
		log(`convex: not copied (per deployment): ${excluded.join(", ")}`);
	}
	if (voice.length > 0) {
		log(
			`convex: not copied (paid voice): ${voice.join(", ")}. If this work needs voice: bun run setup:worktree --skip-install --convex-env-from ${source.name} --with-voice`
		);
	}
};

const isSymlink = (path: string): boolean => {
	try {
		return lstatSync(path).isSymbolicLink();
	} catch {
		return false;
	}
};

/**
 * Points app env files' Convex URL lines at this worktree's deployment. A
 * linked file becomes a copy first, so the main worktree's file is untouched.
 * A file that is already a copy changes only with `copiesToo` (a `--convex`
 * run), so a plain re-run keeps URLs the user set by hand.
 */
export const pointEnvFilesAt = (
	root: string,
	files: readonly string[],
	target: DeploymentFacts,
	copiesToo: boolean
) => {
	if (!(target.url && target.siteUrl)) {
		log(
			`env: packages/backend/.env.local has no Convex URL and site URL; set the apps' *CONVEX_URL to ${target.name} by hand`
		);
		return;
	}
	const urls = { siteUrl: target.siteUrl, url: target.url };
	for (const file of files) {
		const path = join(root, file);
		if (file === `${BACKEND_DIR}/.env.local` || !existsSync(path)) {
			continue;
		}
		const wasLink = isSymlink(path);
		if (!(wasLink || copiesToo)) {
			continue;
		}
		const before = readFileSync(path, "utf8");
		const { content, keys } = rewriteConvexUrls(before, urls);
		if (keys.length === 0 || content === before) {
			continue;
		}
		if (wasLink) {
			rmSync(path);
		}
		writeFileSync(path, content, { mode: ENV_FILE_MODE });
		log(
			`env: ${wasLink ? "copied" : "updated"} ${file}: ${keys.join(", ")} -> ${target.name}`
		);
	}
};

/** The main deployment's facts with team/project, probed once on first use. */
const lazyScope = (
	root: string,
	mainRoot: string
): (() => DeploymentFacts | undefined) => {
	let probed = false;
	let scope: DeploymentFacts | undefined;
	return () => {
		if (!probed) {
			probed = true;
			const mainEnv = readBackendEnv(mainRoot);
			// The main file rarely names its team/project; the CLI resolves a bare name.
			scope =
				mainEnv && !(mainEnv.team && mainEnv.project)
					? { ...mainEnv, ...probeDeployment(root, mainEnv.name) }
					: mainEnv;
		}
		return scope;
	};
};

/** Runs the Convex steps for a non-main worktree. */
export const setupConvex = (
	root: string,
	mainRoot: string,
	envFiles: readonly string[],
	options: ConvexOptions
) => {
	const ctx: Context = {
		root,
		scope: lazyScope(root, mainRoot),
		taken: otherWorktreeDeployments(root),
	};
	const envSource = resolveEnvSource(
		options.envFrom,
		options.request,
		readBackendEnv(mainRoot)
	);
	if (!options.request && envSource.kind === "skip") {
		// No flags: no Convex calls. Still point linked app env files at a
		// deployment this worktree already has, unless another worktree uses it.
		const own = readBackendEnv(root);
		const refusal = own && refuseDeployment("target", own, ctx.taken);
		if (refusal) {
			log(`env: app env files left as they are: ${refusal}`);
		} else if (own) {
			pointEnvFilesAt(root, envFiles, own, false);
		}
		return;
	}
	assertConvexCli(root);
	const target = options.request
		? ensureDeployment(ctx, options.request, options.expiration)
		: readBackendEnv(root);
	if (!target) {
		throw new Error(
			"--convex-env-from needs this worktree's own deployment: add --convex new"
		);
	}
	refuse("target", target, ctx);
	if (envSource.kind === "skip") {
		if (envSource.reason) {
			log(`convex: ${envSource.reason}`);
		}
	} else {
		copyEnv(ctx, envSource, target, options.withVoice);
	}
	pointEnvFilesAt(root, envFiles, target, Boolean(options.request));
};
