import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface WorkspacePackage {
	/**
	 * Whether the `lint` script is exactly `biome check .`, which Biome on the
	 * changed files already covers (check:changed then skips the package-wide run).
	 */
	biomeOnlyLint: boolean;
	/** Directory relative to the repo root, POSIX separators, no trailing slash. */
	dir: string;
	/**
	 * The directories ESLint runs over when the `lint` script is exactly
	 * `biome check . && eslint <dirs>` (backend: `["convex"]`), so check:changed
	 * can run ESLint on just the changed files there. Empty for any other script.
	 */
	eslintDirs: string[];
	/** Package name from its package.json, e.g. `@xolace/web`. */
	name: string;
	/** Whether vitest is a direct dependency (decides how sibling tests run). */
	usesVitest: boolean;
}

interface PackageJson {
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	name?: string;
	scripts?: Record<string, string>;
	workspaces?: string[] | { packages?: string[] };
}

const TRAILING_WILDCARD = /\/\*$/;
const BIOME_THEN_ESLINT = /^biome check \.\s*&&\s*eslint\s+(.+)$/;
const WHITESPACE = /\s+/;

/** The ESLint targets of a `biome check . && eslint <dirs>` script, else none. */
export const eslintDirsOf = (script: string | undefined): string[] => {
	const match = BIOME_THEN_ESLINT.exec(script?.trim() ?? "");
	const targets = match?.[1]?.split(WHITESPACE) ?? [];
	// A flag (`--fix`, `--max-warnings 0`) changes what the run means: lint the whole package.
	return targets.some((target) => target.startsWith("-")) ? [] : targets;
};

const readPackageJson = (path: string): PackageJson =>
	JSON.parse(readFileSync(path, "utf8")) as PackageJson;

/** The workspace globs from the root package.json (`apps/*`, `packages/*`). */
export const readWorkspaceGlobs = (root: string): string[] => {
	const { workspaces } = readPackageJson(join(root, "package.json"));
	if (Array.isArray(workspaces)) {
		return workspaces;
	}
	return workspaces?.packages ?? [];
};

/**
 * Expands workspace globs into candidate directories. Only the two shapes this
 * repo uses are supported: `parent/*` and a literal directory.
 */
export const expandWorkspaceGlob = (
	root: string,
	pattern: string
): string[] => {
	if (!TRAILING_WILDCARD.test(pattern)) {
		return [pattern];
	}
	const parent = pattern.replace(TRAILING_WILDCARD, "");
	if (!existsSync(join(root, parent))) {
		return [];
	}
	return readdirSync(join(root, parent), { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => `${parent}/${entry.name}`);
};

/** Expands the root workspace globs into the packages that exist on disk. */
export const listWorkspacePackages = (root: string): WorkspacePackage[] => {
	const packages: WorkspacePackage[] = [];
	for (const pattern of readWorkspaceGlobs(root)) {
		for (const dir of expandWorkspaceGlob(root, pattern)) {
			const manifestPath = join(root, dir, "package.json");
			if (!existsSync(manifestPath)) {
				continue;
			}
			const manifest = readPackageJson(manifestPath);
			const deps = { ...manifest.dependencies, ...manifest.devDependencies };
			packages.push({
				biomeOnlyLint: manifest.scripts?.lint?.trim() === "biome check .",
				dir,
				eslintDirs: eslintDirsOf(manifest.scripts?.lint),
				name: manifest.name ?? dir,
				usesVitest: "vitest" in deps,
			});
		}
	}
	return packages.sort((a, b) => a.dir.localeCompare(b.dir));
};

/** Synchronous git helper; returns trimmed stdout or throws with stderr. */
export const git = (args: string[], cwd: string): string => {
	const result = spawnSync("git", args, { cwd, encoding: "utf8" });
	if (result.status !== 0) {
		throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
	}
	return result.stdout.trim();
};

/** Root of the git worktree that contains `cwd`. */
export const findRepoRoot = (cwd: string): string =>
	git(["rev-parse", "--show-toplevel"], cwd);

/** Per-worktree state written by setup:worktree (gitignored). */
export const STATE_DIR = ".xolace";

/** The ref check:changed diffs against, saved by `setup:worktree --base`. */
export const SAVED_BASE_FILE = `${STATE_DIR}/base`;

/** Whether `ref` names a commit in the checkout at `root`. */
export const refExists = (ref: string, root: string): boolean =>
	spawnSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
		cwd: root,
		stdio: "ignore",
	}).status === 0;

const FNV_OFFSET_BASIS = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

/** 32-bit FNV-1a; stable across runs and machines for the same string. */
export const fnv1a = (input: string): number => {
	let hash = FNV_OFFSET_BASIS;
	for (const byte of new TextEncoder().encode(input)) {
		// biome-ignore lint/suspicious/noBitwiseOperators: FNV-1a is defined with xor
		hash ^= byte;
		hash = Math.imul(hash, FNV_PRIME);
	}
	// biome-ignore lint/suspicious/noBitwiseOperators: coerce to unsigned 32-bit
	return hash >>> 0;
};
