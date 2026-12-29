/**
 * Idempotent setup for a fresh git worktree. Safe to re-run.
 *
 *   1. Writes `.xolace/setup-running`, then `setup-done` or `setup-failed`
 *      (scripts/lib/setup-marker.ts); waits first while another run holds it.
 *   2. `bun install --frozen-lockfile`.
 *   3. Symlinks gitignored env files (`.env`, `.env.local` at the root and in
 *      every workspace package) from the main worktree when missing here.
 *      Files that pin a Convex deployment, and the backend's `.env.local` (the
 *      Convex CLI writes it), are NOT linked: each worktree needs its own dev
 *      deployment, and a symlink would let the CLI overwrite the main file.
 *   4. Convex, only when asked (scripts/lib/convex-worktree.ts):
 *      `--convex new` creates this worktree's own dev deployment,
 *      (expires in 5 days, the most Convex allows; `--convex-expiration`),
 *      `--convex <ref>` selects an existing dev deployment instead. Env vars
 *      are copied into a deployment this worktree created (values are never
 *      printed): from `--convex-env-from <deployment>`, else from the main
 *      worktree's dev deployment when the target has none yet;
 *      `--convex-env-from none` copies nothing. The ElevenLabs keys (paid
 *      audio) are left out unless `--with-voice`. Then app env files that set a
 *      `*CONVEX_URL` / `*CONVEX_SITE_URL` become copies pointing at it.
 *   5. `--base <branch>` saves the branch this work stacks on to
 *      `.xolace/base`; check:changed diffs against it. `--base none` clears it.
 *      It is checked before anything else runs.
 *   6. Picks stable per-worktree dev ports and writes `.xolace/ports.json`.
 *
 * Usage: bun run setup:worktree [--skip-install] [--convex new|<ref>]
 *          [--convex-env-from <deployment>|none] [--convex-expiration <when>]
 *          [--with-voice]
 *          [--base <branch>|none]
 */
import { spawnSync } from "node:child_process";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import {
	type ConvexOptions,
	type ConvexRequest,
	DEFAULT_EXPIRATION,
	readBackendEnv,
	setupConvex,
} from "./lib/convex-worktree";
import { holdWorktree, writeMarker } from "./lib/setup-marker";
import {
	findRepoRoot,
	fnv1a,
	git,
	listWorkspacePackages,
	refExists,
	SAVED_BASE_FILE,
	STATE_DIR,
} from "./lib/workspace";

export const ENV_FILE_NAMES = [".env", ".env.local"] as const;

/** Default dev ports. The main worktree keeps these exactly. */
export const BASE_PORTS = {
	admin: 3002,
	docs: 4000,
	metro: 8081,
	web: 3001,
} as const;

export type PortName = keyof typeof BASE_PORTS;
export type Ports = Record<PortName, number>;

/**
 * Ports move in steps of 10 so web (3001+10n) and admin (3002+10n) never land
 * on each other across worktrees, and 99 slots keep web/admin below docs (4000).
 */
export const PORT_STRIDE = 10;
export const PORT_SLOTS = 99;

const CONVEX_DEPLOYMENT_LINE = /^\s*(export\s+)?CONVEX_DEPLOYMENT\s*=/m;

// ---------------------------------------------------------------------------
// Pure parts (unit-tested in setup-worktree.test.ts)
// ---------------------------------------------------------------------------

/** Slot 0 is reserved for the main worktree; others get 1..PORT_SLOTS. */
export const portSlotFor = (worktreePath: string, isMain: boolean): number =>
	isMain ? 0 : 1 + (fnv1a(worktreePath) % PORT_SLOTS);

export const portsForSlot = (slot: number): Ports => ({
	admin: BASE_PORTS.admin + slot * PORT_STRIDE,
	docs: BASE_PORTS.docs + slot * PORT_STRIDE,
	metro: BASE_PORTS.metro + slot * PORT_STRIDE,
	web: BASE_PORTS.web + slot * PORT_STRIDE,
});

/** Every env file path (relative to the repo root) worth linking. */
export const envFileCandidates = (packageDirs: readonly string[]): string[] => {
	const dirs = ["", ...packageDirs];
	return dirs.flatMap((dir) =>
		ENV_FILE_NAMES.map((name) => (dir ? `${dir}/${name}` : name))
	);
};

export type EnvAction =
	| { action: "link"; file: string }
	| { action: "skip"; file: string; reason: string };

export interface EnvFileFacts {
	/** The main worktree's copy sets CONVEX_DEPLOYMENT. */
	definesConvexDeployment: (file: string) => boolean;
	/** Present in the main worktree. */
	inMain: (file: string) => boolean;
	/** Present (file or symlink) in this worktree. */
	inWorktree: (file: string) => boolean;
	/** `.env.local` next to a `convex/` folder: the Convex CLI writes CONVEX_DEPLOYMENT here. */
	isConvexCliFile: (file: string) => boolean;
}

/** Decides, per candidate env file, whether to link it. Missing-in-main files are dropped. */
export const planEnvLinks = (
	candidates: readonly string[],
	facts: EnvFileFacts
): EnvAction[] => {
	const actions: EnvAction[] = [];
	for (const file of candidates) {
		if (!facts.inMain(file)) {
			continue;
		}
		if (facts.inWorktree(file)) {
			actions.push({ action: "skip", file, reason: "already present" });
		} else if (facts.isConvexCliFile(file)) {
			actions.push({
				action: "skip",
				file,
				reason:
					"the Convex CLI writes this file; `setup:worktree --convex new` creates this worktree's own",
			});
		} else if (facts.definesConvexDeployment(file)) {
			actions.push({
				action: "skip",
				file,
				reason:
					"sets CONVEX_DEPLOYMENT; create this worktree's own dev deployment instead",
			});
		} else {
			actions.push({ action: "link", file });
		}
	}
	return actions;
};

export const definesConvexDeployment = (content: string): boolean =>
	CONVEX_DEPLOYMENT_LINE.test(content);

export interface SetupArgs {
	base?: string;
	convex: ConvexOptions;
	skipInstall: boolean;
}

const VALUE_FLAGS = [
	"--base",
	"--convex",
	"--convex-env-from",
	"--convex-expiration",
] as const;

const convexRequest = (
	value: string | undefined
): ConvexRequest | undefined => {
	if (!value) {
		return;
	}
	return value === "new" ? { kind: "new" } : { kind: "select", ref: value };
};

export const parseSetupArgs = (argv: readonly string[]): SetupArgs => {
	const values = new Map<string, string>();
	for (const flag of VALUE_FLAGS) {
		const index = argv.indexOf(flag);
		if (index === -1) {
			continue;
		}
		const value = argv[index + 1];
		if (!value || value.startsWith("--")) {
			throw new Error(`${flag} needs a value`);
		}
		values.set(flag, value);
	}
	const convex = values.get("--convex");
	return {
		base: values.get("--base"),
		convex: {
			envFrom: values.get("--convex-env-from"),
			expiration: values.get("--convex-expiration") ?? DEFAULT_EXPIRATION,
			request: convexRequest(convex),
			withVoice: argv.includes("--with-voice"),
		},
		skipInstall: argv.includes("--skip-install"),
	};
};

/**
 * The ref check:changed should diff against for `--base <branch>`: the remote
 * branch when there is one (what the PR is compared with), else the local one.
 */
export const baseCandidates = (branch: string): string[] =>
	branch.startsWith("origin/") ? [branch] : [`origin/${branch}`, branch];

export const chooseBaseRef = (
	branch: string,
	exists: (ref: string) => boolean
): string | undefined => baseCandidates(branch).find(exists);

/** `--base none` clears the saved base: check:changed goes back to its defaults. */
export const CLEAR_BASE = "none";

export type BasePlan = { kind: "clear" } | { kind: "set"; ref: string };

/** Resolves `--base` up front, so a typo fails before any install or deployment. */
export const planBase = (
	branch: string,
	exists: (ref: string) => boolean
): BasePlan => {
	if (branch === CLEAR_BASE) {
		return { kind: "clear" };
	}
	const ref = chooseBaseRef(branch, exists);
	if (!ref) {
		throw new Error(
			`--base ${branch}: no such branch (tried ${baseCandidates(branch).join(" and ")}); fetch it first`
		);
	}
	return { kind: "set", ref };
};

/** First `worktree` entry of `git worktree list --porcelain` is the main checkout. */
export const parseMainWorktree = (porcelain: string): string | undefined => {
	for (const line of porcelain.split("\n")) {
		if (line.startsWith("worktree ")) {
			return line.slice("worktree ".length).trim();
		}
	}
};

// ---------------------------------------------------------------------------
// Side effects
// ---------------------------------------------------------------------------

const log = (message: string) => {
	process.stdout.write(`${message}\n`);
};

const pathPresent = (path: string): boolean => {
	try {
		lstatSync(path);
		return true;
	} catch {
		return false;
	}
};

const install = (root: string) => {
	log("$ bun install --frozen-lockfile");
	const result = spawnSync("bun", ["install", "--frozen-lockfile"], {
		cwd: root,
		stdio: "inherit",
	});
	if (result.status !== 0) {
		throw new Error(
			"bun install --frozen-lockfile failed (lockfile out of date?)"
		);
	}
};

/** Links env files from the main worktree; returns every candidate path. */
const linkEnvFiles = (root: string, mainRoot: string): string[] => {
	const packageDirs = listWorkspacePackages(root).map((pkg) => pkg.dir);
	const candidates = envFileCandidates(packageDirs);
	const actions = planEnvLinks(candidates, {
		definesConvexDeployment: (file) =>
			definesConvexDeployment(readFileSync(join(mainRoot, file), "utf8")),
		inMain: (file) => existsSync(join(mainRoot, file)),
		inWorktree: (file) => pathPresent(join(root, file)),
		isConvexCliFile: (file) =>
			basename(file) === ".env.local" &&
			existsSync(join(root, dirname(file), "convex")),
	});
	if (actions.length === 0) {
		log("env: the main worktree has no .env/.env.local files to link");
	}
	for (const entry of actions) {
		if (entry.action === "skip") {
			log(`env: skip ${entry.file} (${entry.reason})`);
			continue;
		}
		const target = join(mainRoot, entry.file);
		mkdirSync(dirname(join(root, entry.file)), { recursive: true });
		symlinkSync(target, join(root, entry.file));
		log(`env: linked ${entry.file} -> ${target}`);
	}
	return candidates;
};

const saveBase = (root: string, plan: BasePlan) => {
	const file = join(root, SAVED_BASE_FILE);
	if (plan.kind === "clear") {
		rmSync(file, { force: true });
		log(`base: cleared ${SAVED_BASE_FILE}; check:changed uses its defaults`);
		return;
	}
	writeFileSync(file, `${plan.ref}\n`);
	log(`base: check:changed will diff against ${plan.ref} (${SAVED_BASE_FILE})`);
};

const writePorts = (root: string, isMain: boolean): Ports => {
	const slot = portSlotFor(root, isMain);
	const ports = portsForSlot(slot);
	const body = { ...ports, slot, worktree: root };
	writeFileSync(
		join(root, STATE_DIR, "ports.json"),
		`${JSON.stringify(body, null, "\t")}\n`
	);
	return ports;
};

const printNextSteps = (
	ports: Ports,
	isMain: boolean,
	hasDeployment: boolean
) => {
	log(`\nports (${STATE_DIR}/ports.json):`);
	for (const [name, port] of Object.entries(ports)) {
		log(`  ${name.padEnd(6)} ${port}`);
	}
	log(
		"  e.g. bun run dev:web -- --port <web>   ·   bun run dev:mobile -- --port <metro>"
	);
	if (isMain) {
		return;
	}
	if (!hasDeployment) {
		log(
			"\nConvex: this worktree has no dev deployment of its own yet. When you need a backend:"
		);
		log("  bun run setup:worktree --skip-install --convex new");
		log(
			"  (copies env vars from the main worktree's dev deployment; --convex-env-from <dev deployment> picks another)"
		);
	}
	log(
		"\nLinked env files point at the main worktree's files: replace a link with"
	);
	log("a copy before editing it, or you will edit the main worktree's file.");
};

const main = () => {
	const root = findRepoRoot(process.cwd());
	try {
		holdWorktree(root, log);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		process.stderr.write(`setup:worktree failed: ${message}\n`);
		process.exitCode = 1;
		return;
	}
	// A cancelled run must not leave `setup-running`, or the next one waits on it.
	// The handler runs once a synchronous step (the install) returns.
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
		process.on(signal, () => {
			writeMarker(root, "setup-failed", `cancelled by ${signal}`);
			process.exit(1);
		});
	}
	try {
		const mainRoot = parseMainWorktree(
			git(["worktree", "list", "--porcelain"], root)
		);
		const isMain = !mainRoot || resolve(mainRoot) === resolve(root);
		const args = parseSetupArgs(process.argv.slice(2));
		const basePlan = args.base
			? planBase(args.base, (ref) => refExists(ref, root))
			: undefined;
		const wantsConvex = Boolean(args.convex.request || args.convex.envFrom);
		if (isMain && wantsConvex) {
			throw new Error(
				"--convex and --convex-env-from are for worktrees; the main worktree keeps its deployment"
			);
		}
		if (!args.skipInstall) {
			install(root);
		}
		if (isMain || !mainRoot) {
			log("env: this is the main worktree; nothing to link");
		} else {
			const envFiles = linkEnvFiles(root, mainRoot);
			setupConvex(root, mainRoot, envFiles, args.convex);
		}
		if (basePlan) {
			saveBase(root, basePlan);
		}
		const ports = writePorts(root, isMain);
		writeMarker(root, "setup-done", JSON.stringify(ports));
		printNextSteps(ports, isMain, Boolean(readBackendEnv(root)));
		log(`\nsetup:worktree done (${STATE_DIR}/setup-done)`);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		writeMarker(root, "setup-failed", message);
		process.stderr.write(`setup:worktree failed: ${message}\n`);
		process.exitCode = 1;
	}
};

if (import.meta.main) {
	main();
}
