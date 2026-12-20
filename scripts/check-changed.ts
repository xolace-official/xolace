/**
 * Checks only what changed since the merge-base with dev (or `--base <ref>`):
 *   1. Biome on changed files Biome understands.
 *   1b. Biome suppressions that hide more than one diagnostic
 *       (`scripts/check-suppressions.ts`).
 *   2. `turbo run check-types` for the packages that own changed files, plus
 *      everything that depends on them (`--filter=...<pkg>`): a backend change
 *      typechecks its clients, which is what guards the Convex contract.
 *   2b. `turbo run lint` only where step 1 doesn't already cover it: a package
 *      whose lint script is something else, or whose own package.json, Biome,
 *      ESLint or tsconfig changed. A root config change lints all.
 *   2c. ESLint on the changed files of a package whose lint is
 *      `biome check . && eslint <dirs>` (backend), in place of 2b. CI still
 *      runs ESLint over the whole package.
 *   2d. Convex codegen drift, when backend `convex/` changed and this
 *      worktree has a dev deployment: codegen runs, and the step fails if it
 *      rewrote `convex/_generated` (a hand edit, or codegen never run).
 *   3. The whole vitest suite of every affected package, as CI runs it: guard
 *      tests that read many files (dev states, the session cascade graph)
 *      sit beside none of them. Root `scripts/` tests and packages without
 *      vitest run the tests next to changed source (`foo.ts` -> `foo.test.ts`)
 *      and changed test files. `--quick` uses that sibling rule everywhere.
 *   3b. Knip, when `apps/mobile` or `knip.jsonc` changed.
 *   4. A warning (never a failure) for changed source files over 200 lines:
 *      `.tsx` anywhere, `.ts` in the client apps (`apps/`).
 *
 * A run that passes is remembered (`scripts/lib/pass-cache.ts`): run again with
 * the same diff and options and it answers from the cache.
 *
 * Usage: bun run check:changed [--base <ref>] [--list] [--quick]
 *                              [--compact | --full] [--no-cache] [--clean]
 *   --base   compare against the merge-base with this ref instead. Default: the
 *            ref in `.xolace/base` (written by `setup:worktree --base`), else
 *            the first of origin/dev, dev, origin/main, main that exists. Work
 *            branches off dev, and dev runs far ahead of main between releases.
 *   --list   print the plan and exit without running anything.
 *   --quick  sibling tests only, for a fast loop. Run without it before
 *            reporting work done.
 *   --compact  print the plan on one line, then only failing steps' output
 *            and the summary. The default when stdout is not a terminal (an
 *            agent's shell), where every passing line costs context.
 *   --full   print every step's output, the default in a terminal.
 *   --no-cache  run every step even if this diff already passed.
 *   --clean  run in a temporary worktree of this branch's commits merged with
 *            the base, so it checks what would land (`scripts/lib/clean-run.ts`).
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { parseEnv } from "node:util";

import { reportLooseSuppressions } from "./check-suppressions";
import { runClean } from "./lib/clean-run";
import { passKey, readPass, writePass } from "./lib/pass-cache";
import {
	findRepoRoot,
	git,
	listWorkspacePackages,
	refExists,
	SAVED_BASE_FILE,
	type WorkspacePackage,
} from "./lib/workspace";

/**
 * Every branch is cut from dev, so dev is the base; main only as a last resort
 * (a clone without dev). origin/dev first: it is what the PR is compared with.
 */
const DEFAULT_BASE_CANDIDATES = [
	"origin/dev",
	"dev",
	"origin/main",
	"main",
] as const;

/** Paths that never affect typecheck or tests. Biome still sees them. */
const INERT_PREFIXES = [".agents/", "docs/"] as const;
const INERT_EXTENSIONS = [".md"] as const;

/** Root Biome config: changes what every file lints as, so it lints every package. */
const ROOT_BIOME_FILES = new Set(["biome.json", "biome.jsonc"]);

/** A package's own files that change how all of its files lint. */
const PACKAGE_LINT_FILES = [
	"package.json",
	"biome.json",
	"biome.jsonc",
	"eslint.config.js",
	"eslint.config.mjs",
	"eslint.config.ts",
	// Type-aware ESLint rules resolve types through it.
	"tsconfig.json",
] as const;

/** Root files that change how every package builds; they widen to "all". */
const GLOBAL_FILES = new Set([
	"bun.lock",
	"bunfig.toml",
	"package.json",
	"tsconfig.json",
	"turbo.json",
]);

const BIOME_EXTENSIONS = new Set([
	".cjs",
	".css",
	".cts",
	".js",
	".json",
	".jsonc",
	".jsx",
	".mjs",
	".mts",
	".ts",
	".tsx",
]);

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts"];
const TEST_INFIXES = [".test", ".spec"] as const;
const TEST_FILE_PATTERN = /\.(test|spec)\.[cm]?[jt]sx?$/;
const DECLARATION_FILE_PATTERN = /\.d\.[cm]?ts$/;

/** The CODING_STANDARDS.md limit for a component file; past it, split by screen area. */
const LONG_FILE_LINES = 200;

/** Everything a passing local run still does not prove. Printed at the end. */
const CI_ONLY = [
	"typecheck/lint/test of packages not affected by your diff",
	"`biome check .` over files you did not change (Biome ran on the changed ones)",
	"ESLint over backend convex files you did not change",
	"tests of packages your diff does not touch (full `turbo run test`)",
	"Convex codegen drift when this worktree has no Convex dev deployment",
	"production builds (next build, expo/EAS, tauri)",
	"web/admin Playwright E2E and mobile Argent E2E (`bun run e2e` in apps/mobile)",
	"live evals for convex/ai/**",
	"bun audit and the semantic PR title check",
] as const;

// ---------------------------------------------------------------------------
// Pure planning (unit-tested in check-changed.test.ts)
// ---------------------------------------------------------------------------

export const isInertPath = (file: string): boolean =>
	INERT_PREFIXES.some((prefix) => file.startsWith(prefix)) ||
	INERT_EXTENSIONS.some((ext) => file.endsWith(ext));

export const isGlobalFile = (file: string): boolean => GLOBAL_FILES.has(file);

export const isBiomeSupported = (file: string): boolean =>
	BIOME_EXTENSIONS.has(posix.extname(file));

export const isTestFile = (file: string): boolean =>
	TEST_FILE_PATTERN.test(file);

/** The package whose directory contains `file` (longest match), if any. */
export const findOwningPackage = (
	file: string,
	packages: readonly WorkspacePackage[]
): WorkspacePackage | undefined => {
	let owner: WorkspacePackage | undefined;
	for (const pkg of packages) {
		const inside = file.startsWith(`${pkg.dir}/`);
		if (inside && (!owner || pkg.dir.length > owner.dir.length)) {
			owner = pkg;
		}
	}
	return owner;
};

/** `src/foo.ts` -> `src/foo.test.ts`, `src/foo.test.tsx`, `src/foo.spec.ts`, ... */
export const siblingTestCandidates = (file: string): string[] => {
	const ext = posix.extname(file);
	if (
		!SOURCE_EXTENSIONS.includes(ext) ||
		isTestFile(file) ||
		DECLARATION_FILE_PATTERN.test(file)
	) {
		return [];
	}
	const stem = file.slice(0, -ext.length);
	const candidates: string[] = [];
	for (const infix of TEST_INFIXES) {
		for (const testExt of SOURCE_EXTENSIONS) {
			candidates.push(`${stem}${infix}${testExt}`);
		}
	}
	return candidates;
};

/** Test files to run: changed tests that still exist, plus existing siblings. */
export const resolveTestFiles = (
	changed: readonly string[],
	exists: (file: string) => boolean
): string[] => {
	const tests = new Set<string>();
	for (const file of changed) {
		if (isInertPath(file)) {
			continue;
		}
		if (isTestFile(file)) {
			if (exists(file)) {
				tests.add(file);
			}
			continue;
		}
		for (const candidate of siblingTestCandidates(file)) {
			if (exists(candidate)) {
				tests.add(candidate);
			}
		}
	}
	return [...tests].sort();
};

export interface LongFile {
	file: string;
	lines: number;
}

/**
 * Whether the ~200-line file rule covers `file`: components anywhere, and the
 * client apps' `.ts` modules (models, hooks). Backend modules and generated or
 * declaration files are exempt.
 */
const isLengthChecked = (file: string): boolean => {
	if (
		isTestFile(file) ||
		file.endsWith(".d.ts") ||
		file.includes(".generated.")
	) {
		return false;
	}
	return (
		file.endsWith(".tsx") || (file.startsWith("apps/") && file.endsWith(".ts"))
	);
};

/** Changed, existing files the length rule covers that are over the limit, longest first. */
export const findLongFiles = (
	files: readonly string[],
	countLines: (file: string) => number
): LongFile[] =>
	files
		.filter(isLengthChecked)
		.map((file) => ({ file, lines: countLines(file) }))
		.filter(({ lines }) => lines > LONG_FILE_LINES)
		.sort((a, b) => b.lines - a.lines);

export interface TestGroup {
	/** Package dir, or "" for files outside any package (run with `bun test`). */
	dir: string;
	/** Test files relative to `dir`; empty runs the package's whole suite. */
	files: string[];
	name: string;
	runner: "bun" | "vitest" | "none";
}

export interface EslintGroup {
	/** Package dir; ESLint runs there so its own config applies. */
	dir: string;
	/** Changed files relative to `dir`. */
	files: string[];
	name: string;
}

export interface CheckPlan {
	affectedPackages: string[];
	biomeFiles: string[];
	/** Run Convex codegen and fail if it rewrites `convex/_generated`. */
	codegen: boolean;
	/** ESLint on changed files, for packages whose package-wide lint is skipped. */
	eslintGroups: EslintGroup[];
	inertOnly: boolean;
	/** Run Knip (mobile only, as CI does). */
	knip: boolean;
	/** Run `lint` in every package (a root config or the root Biome config changed). */
	lintAll: boolean;
	/** Packages whose package-wide `lint` still has to run (no dependents). */
	lintPackages: string[];
	runAllPackages: boolean;
	testGroups: TestGroup[];
}

/**
 * A package's `lint` adds nothing to Biome-on-changed-files when it is only
 * `biome check .` (or that plus ESLint, which step 2c runs on the changed
 * files) and nothing changed that affects how its other files lint.
 */
const needsPackageLint = (
	pkg: WorkspacePackage,
	changed: ReadonlySet<string>
): boolean =>
	(!pkg.biomeOnlyLint && pkg.eslintDirs.length === 0) ||
	PACKAGE_LINT_FILES.some((file) => changed.has(`${pkg.dir}/${file}`));

/**
 * Changed, existing source files under a package's ESLint dirs. ESLint itself
 * skips what its config ignores (`convex/_generated`).
 */
const eslintFilesOf = (
	pkg: WorkspacePackage,
	live: readonly string[]
): string[] =>
	live
		.filter(
			(file) =>
				SOURCE_EXTENSIONS.includes(posix.extname(file)) &&
				pkg.eslintDirs.some((dir) => file.startsWith(`${pkg.dir}/${dir}/`))
		)
		.map((file) => file.slice(pkg.dir.length + 1));

const planEslintGroups = (
	packages: readonly WorkspacePackage[],
	live: readonly string[],
	linted: ReadonlySet<string>
): EslintGroup[] =>
	packages
		.filter((pkg) => pkg.eslintDirs.length > 0 && !linted.has(pkg.name))
		.map((pkg) => ({
			dir: pkg.dir,
			files: eslintFilesOf(pkg, live),
			name: pkg.name,
		}))
		.filter((group) => group.files.length > 0);

const ROOT_GROUP = "";

const runnerFor = (pkg: WorkspacePackage | undefined): TestGroup["runner"] => {
	if (!pkg) {
		return "bun";
	}
	return pkg.usesVitest ? "vitest" : "none";
};

export const groupTestsByPackage = (
	tests: readonly string[],
	packages: readonly WorkspacePackage[]
): TestGroup[] => {
	const groups = new Map<string, TestGroup>();
	for (const file of tests) {
		const pkg = findOwningPackage(file, packages);
		const key = pkg?.dir ?? ROOT_GROUP;
		const group = groups.get(key) ?? {
			dir: key,
			files: [],
			name: pkg?.name ?? "(repo root)",
			runner: runnerFor(pkg),
		};
		group.files.push(pkg ? file.slice(pkg.dir.length + 1) : file);
		groups.set(key, group);
	}
	return [...groups.values()].sort((a, b) => a.dir.localeCompare(b.dir));
};

/** Backend source codegen reads: a change here can change `convex/_generated`. */
const CONVEX_DIR = "packages/backend/convex/";

/** Knip checks only the mobile workspace (knip.jsonc), as CI does. */
const KNIP_PREFIXES = ["apps/mobile/", "knip.jsonc"] as const;

/**
 * Tests to run. Every vitest package a change touches runs its whole suite,
 * as CI does: guard tests that read many files sit beside none of them. Root
 * `scripts/` tests and packages without vitest keep the sibling rule, and
 * `quick` keeps it everywhere.
 */
export const planTestGroups = (
	changed: readonly string[],
	packages: readonly WorkspacePackage[],
	exists: (file: string) => boolean,
	scope: { affected: ReadonlySet<string>; all: boolean; quick: boolean }
): TestGroup[] => {
	const siblings = groupTestsByPackage(
		resolveTestFiles(changed, exists),
		packages
	);
	if (scope.quick) {
		return siblings;
	}
	const suites: TestGroup[] = packages
		.filter(
			(pkg) => pkg.usesVitest && (scope.all || scope.affected.has(pkg.name))
		)
		.map((pkg) => ({
			dir: pkg.dir,
			files: [],
			name: pkg.name,
			runner: "vitest",
		}));
	const suiteDirs = new Set(suites.map((group) => group.dir));
	return [
		...siblings.filter((group) => !suiteDirs.has(group.dir)),
		...suites,
	].sort((a, b) => a.dir.localeCompare(b.dir));
};

export const planChecks = (
	changed: readonly string[],
	packages: readonly WorkspacePackage[],
	exists: (file: string) => boolean,
	options: { quick?: boolean } = {}
): CheckPlan => {
	const live = changed.filter(exists);
	const biomeFiles = live.filter(isBiomeSupported);
	const relevant = changed.filter((file) => !isInertPath(file));
	const runAllPackages = relevant.some(isGlobalFile);
	const changedSet = new Set(changed);
	const affected = new Set<string>();
	const lint = new Set<string>();
	for (const file of relevant) {
		const pkg = findOwningPackage(file, packages);
		if (pkg) {
			affected.add(pkg.name);
			if (needsPackageLint(pkg, changedSet)) {
				lint.add(pkg.name);
			}
		}
	}
	const lintAll =
		runAllPackages || relevant.some((file) => ROOT_BIOME_FILES.has(file));
	return {
		affectedPackages: [...affected].sort(),
		biomeFiles,
		codegen:
			runAllPackages || relevant.some((file) => file.startsWith(CONVEX_DIR)),
		eslintGroups: lintAll ? [] : planEslintGroups(packages, live, lint),
		inertOnly: changed.length > 0 && relevant.length === 0,
		knip:
			runAllPackages ||
			relevant.some((file) =>
				KNIP_PREFIXES.some((prefix) => file.startsWith(prefix))
			),
		lintAll,
		lintPackages: [...lint].sort(),
		runAllPackages,
		testGroups: planTestGroups(changed, packages, exists, {
			affected,
			all: runAllPackages,
			quick: options.quick ?? false,
		}),
	};
};

const TURBO_FLAGS = [
	"--continue",
	"--output-logs=errors-only",
	"--ui=stream",
] as const;

/** `check-types` for affected packages and everything that depends on them. */
export const turboArgs = (plan: CheckPlan): string[] | null => {
	if (!plan.runAllPackages && plan.affectedPackages.length === 0) {
		return null;
	}
	const filters = plan.runAllPackages
		? []
		: plan.affectedPackages.map((name) => `--filter=...${name}`);
	return ["run", "check-types", ...filters, ...TURBO_FLAGS];
};

/** Package-wide `lint`, only where Biome on the changed files isn't enough. */
export const turboLintArgs = (plan: CheckPlan): string[] | null => {
	if (!plan.lintAll && plan.lintPackages.length === 0) {
		return null;
	}
	const filters = plan.lintAll
		? []
		: plan.lintPackages.map((name) => `--filter=${name}`);
	return ["run", "lint", ...filters, ...TURBO_FLAGS];
};

const TURBO_FAILED_LINE = /^\s*Failed:\s+(\S+)/;

/** Pulls `pkg#task` names out of turbo's closing "Failed:" lines. */
export const parseTurboFailures = (output: string): string[] => {
	const failures: string[] = [];
	for (const line of output.split("\n")) {
		const match = TURBO_FAILED_LINE.exec(line);
		if (match?.[1]) {
			failures.push(match[1]);
		}
	}
	return failures;
};

// ---------------------------------------------------------------------------
// Git + process plumbing
// ---------------------------------------------------------------------------

export interface Options {
	base?: string;
	/** In a temporary worktree merged with the base. */
	clean: boolean;
	/** Only failing output and the summary. */
	compact: boolean;
	listOnly: boolean;
	noCache: boolean;
	quick: boolean;
}

/** `isTerminal`: whether stdout is a TTY, which picks compact or full by default. */
export const parseArgs = (
	argv: readonly string[],
	isTerminal: boolean
): Options => {
	const baseIndex = argv.indexOf("--base");
	const base = baseIndex === -1 ? undefined : argv[baseIndex + 1];
	if (baseIndex !== -1 && !base) {
		throw new Error("--base needs a git ref, e.g. --base origin/dev");
	}
	if (argv.includes("--compact") && argv.includes("--full")) {
		throw new Error("pass --compact or --full, not both");
	}
	let compact = !isTerminal;
	if (argv.includes("--compact")) {
		compact = true;
	} else if (argv.includes("--full")) {
		compact = false;
	}
	return {
		base,
		clean: argv.includes("--clean"),
		compact,
		listOnly: argv.includes("--list"),
		noCache: argv.includes("--no-cache"),
		quick: argv.includes("--quick"),
	};
};

/**
 * Compact output: a passing step prints nothing, a failing one prints its
 * heading and the output it buffered. Set once from the options in `main`.
 */
const display: { compact: boolean } = { compact: false };

/** The ref in `.xolace/base`, if the file has one. */
export const parseSavedBase = (content: string): string | undefined =>
	content
		.split("\n")
		.map((line) => line.trim())
		.find(Boolean);

const readSavedBase = (root: string): string | undefined => {
	const file = join(root, SAVED_BASE_FILE);
	return existsSync(file)
		? parseSavedBase(readFileSync(file, "utf8"))
		: undefined;
};

export interface BaseChoice {
	ref: string;
	/** Where the ref came from, for the plan line. */
	source: string;
	/** Set when `.xolace/base` names a ref that is gone (merged and pruned). */
	staleSaved?: string;
}

/**
 * The ref to diff against: `--base`, else the saved base, else the first
 * default that exists. A saved base that no longer exists falls back to the
 * defaults (its branch was merged and pruned), with `staleSaved` set.
 */
export const pickBaseRef = (
	exists: (ref: string) => boolean,
	requested?: string,
	saved?: string
): BaseChoice => {
	if (requested) {
		if (!exists(requested)) {
			throw new Error(`No base ref ${requested}. Pass another --base <ref>.`);
		}
		return { ref: requested, source: "--base" };
	}
	if (saved && exists(saved)) {
		return { ref: saved, source: SAVED_BASE_FILE };
	}
	const ref = DEFAULT_BASE_CANDIDATES.find(exists);
	if (!ref) {
		throw new Error(
			`No base ref found (tried ${DEFAULT_BASE_CANDIDATES.join(", ")}). Pass --base <ref>.`
		);
	}
	return saved
		? { ref, source: "default", staleSaved: saved }
		: { ref, source: "default" };
};

const resolveBase = (
	root: string,
	requested?: string
): BaseChoice & { sha: string } => {
	const choice = pickBaseRef(
		(candidate) => refExists(candidate, root),
		requested,
		requested ? undefined : readSavedBase(root)
	);
	if (choice.staleSaved) {
		process.stderr.write(
			`warning: ${SAVED_BASE_FILE} names ${choice.staleSaved}, which no longer exists; using ${choice.ref}. Reset it with \`bun run setup:worktree --skip-install --base none\`.\n`
		);
	}
	return { ...choice, sha: git(["merge-base", "HEAD", choice.ref], root) };
};

const splitLines = (text: string): string[] =>
	text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);

const listUntrackedFiles = (root: string): string[] =>
	splitLines(git(["ls-files", "--others", "--exclude-standard"], root));

/** Committed since base + staged + unstaged (one diff vs. the work tree) + untracked. */
const listChangedFiles = (
	root: string,
	base: string,
	untracked: readonly string[]
): string[] => {
	const tracked = splitLines(git(["diff", "--name-only", base], root));
	return [...new Set([...tracked, ...untracked])].sort();
};

interface RunResult {
	code: number;
	output: string;
}

const runCommand = (
	command: string,
	args: readonly string[],
	cwd: string,
	env?: Record<string, string>
): Promise<RunResult> =>
	new Promise((resolve) => {
		const child = spawn(command, args, {
			cwd,
			env: env ? { ...process.env, ...env } : process.env,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		const forward = (chunk: Buffer, sink: NodeJS.WriteStream) => {
			output += chunk.toString();
			if (!display.compact) {
				sink.write(chunk);
			}
		};
		child.stdout.on("data", (chunk: Buffer) => forward(chunk, process.stdout));
		child.stderr.on("data", (chunk: Buffer) => forward(chunk, process.stderr));
		child.on("error", (error) => resolve({ code: 1, output: String(error) }));
		child.on("close", (code) => resolve({ code: code ?? 1, output }));
	});

interface StepResult {
	detail: string;
	ms: number;
	name: string;
	status: "pass" | "fail" | "skip" | "warn";
}

const MS_PER_SECOND = 1000;

const formatDuration = (ms: number): string =>
	`${(ms / MS_PER_SECOND).toFixed(1)}s`;

const writeHeading = (text: string) => {
	process.stdout.write(`\n=== ${text}\n`);
};

/** A step's heading; compact output prints it only with a failure under it. */
const heading = (text: string) => {
	if (!display.compact) {
		writeHeading(text);
	}
};

type StepOutcome = Omit<StepResult, "ms" | "name"> & {
	/** What the step's command printed, shown under a compact failure. */
	output?: string;
};

const timed = async (
	name: string,
	run: () => Promise<StepOutcome>
): Promise<StepResult> => {
	heading(name);
	const start = performance.now();
	const { output, ...result } = await run();
	if (display.compact && result.status === "fail" && output) {
		writeHeading(name);
		process.stdout.write(output.endsWith("\n") ? output : `${output}\n`);
	}
	return { ...result, ms: performance.now() - start, name };
};

const skip = (name: string, detail: string): StepResult => ({
	detail,
	ms: 0,
	name,
	status: "skip",
});

const runBiome = (root: string, files: string[]): Promise<StepResult> =>
	timed("biome check (changed files)", async () => {
		const { code, output } = await runCommand(
			"bunx",
			[
				"biome",
				"check",
				// Warnings mark rules old code still breaks (nested ternaries):
				// they fail only on files this branch touches.
				"--error-on-warnings",
				"--no-errors-on-unmatched",
				"--files-ignore-unknown=true",
				...files,
			],
			root
		);
		return {
			detail: `${files.length} file(s)`,
			output,
			status: code === 0 ? "pass" : "fail",
		};
	});

const runTurbo = (
	root: string,
	name: string,
	scope: string,
	args: string[]
): Promise<StepResult> =>
	timed(name, async () => {
		const { code, output } = await runCommand("bunx", ["turbo", ...args], root);
		if (code === 0) {
			return { detail: scope, status: "pass" };
		}
		const failures = parseTurboFailures(output);
		const failed =
			failures.length > 0 ? failures.join(", ") : "see turbo output above";
		return { detail: `${scope}; failed: ${failed}`, output, status: "fail" };
	});

const testCommand = (group: TestGroup): [string, string[]] =>
	group.runner === "vitest"
		? ["bunx", ["vitest", "run", ...group.files]]
		: ["bun", ["test", ...group.files.map((file) => `./${file}`)]];

const runEslintGroup = (
	root: string,
	group: EslintGroup
): Promise<StepResult> =>
	timed(`eslint: ${group.name} (changed files)`, async () => {
		const { code, output } = await runCommand(
			"bunx",
			["eslint", "--no-warn-ignored", ...group.files],
			join(root, group.dir)
		);
		return {
			detail: `${group.files.length} file(s)`,
			output,
			status: code === 0 ? "pass" : "fail",
		};
	});

const runTestGroup = (root: string, group: TestGroup): Promise<StepResult> => {
	const name = `tests: ${group.name}`;
	if (group.runner === "none") {
		return Promise.resolve(
			skip(name, `no vitest in ${group.dir}/package.json; CI runs its tests`)
		);
	}
	return timed(name, async () => {
		const [command, args] = testCommand(group);
		const { code, output } = await runCommand(
			command,
			args,
			join(root, group.dir)
		);
		return {
			detail: group.files.join(", ") || "whole suite",
			output,
			status: code === 0 ? "pass" : "fail",
		};
	});
};

const runKnip = (root: string): Promise<StepResult> =>
	timed("knip (mobile)", async () => {
		// As CI: app.config.ts throws on missing EAS env only when CI=true.
		const { code, output } = await runCommand("bun", ["run", "knip"], root, {
			CI: "false",
		});
		return {
			detail: "unused files, exports and dependencies",
			output,
			status: code === 0 ? "pass" : "fail",
		};
	});

const BACKEND_DIR = "packages/backend";
const GENERATED_DIR = `${BACKEND_DIR}/convex/_generated`;

/** Whether `convex codegen` can run here: it evaluates the app against a deployment. */
const hasConvexDeployment = (root: string): boolean => {
	if (process.env.CONVEX_DEPLOYMENT || process.env.CONVEX_DEPLOY_KEY) {
		return true;
	}
	const envFile = join(root, BACKEND_DIR, ".env.local");
	return (
		existsSync(envFile) &&
		Boolean(parseEnv(readFileSync(envFile, "utf8")).CONVEX_DEPLOYMENT)
	);
};

/** One hash of every file under `convex/_generated`, to see whether codegen rewrote it. */
const generatedDigest = (root: string): string => {
	const dir = join(root, GENERATED_DIR);
	const hash = createHash("sha256");
	if (existsSync(dir)) {
		const files = readdirSync(dir, { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => join(entry.parentPath, entry.name))
			.sort();
		for (const file of files) {
			hash.update(file).update(readFileSync(file));
		}
	}
	return hash.digest("hex");
};

const CODEGEN_STEP = "convex codegen drift";

const runCodegen = (root: string): Promise<StepResult> => {
	if (!hasConvexDeployment(root)) {
		return Promise.resolve(
			skip(
				CODEGEN_STEP,
				"no Convex dev deployment here; CI checks it (`bun run codegen --local` in packages/backend regenerates without one)"
			)
		);
	}
	return timed(CODEGEN_STEP, async () => {
		const before = generatedDigest(root);
		const { code, output } = await runCommand(
			"bunx",
			["--no-install", "convex", "codegen", "--typecheck", "disable"],
			join(root, BACKEND_DIR)
		);
		if (code !== 0) {
			return {
				detail: "codegen failed; see its output above",
				output,
				status: "fail",
			};
		}
		if (generatedDigest(root) !== before) {
			return {
				detail: `codegen rewrote ${GENERATED_DIR}: review and commit it, never hand-edit it`,
				status: "fail",
			};
		}
		return { detail: `${GENERATED_DIR} up to date`, status: "pass" };
	});
};

const printPlan = (
	base: { ref: string; sha: string; source: string },
	changed: string[],
	plan: CheckPlan
) => {
	if (display.compact) {
		const packages = plan.runAllPackages
			? "all packages"
			: plan.affectedPackages.join(", ") || "no packages";
		process.stdout.write(
			`check:changed: ${changed.length} file(s) since ${base.ref} (${base.sha.slice(0, 12)}); ${packages}. --list for the plan.\n`
		);
		return;
	}
	process.stdout.write(
		`base: ${base.sha.slice(0, 12)} (merge-base with ${base.ref}, from ${base.source})\n`
	);
	process.stdout.write(`changed files: ${changed.length}\n`);
	process.stdout.write(`biome files: ${plan.biomeFiles.length}\n`);
	let packagesLine = plan.affectedPackages.join(", ") || "(none)";
	if (plan.runAllPackages) {
		packagesLine = "ALL (root config changed)";
	}
	process.stdout.write(`affected packages: ${packagesLine}\n`);
	process.stdout.write(`package-wide lint: ${lintScope(plan)}\n`);
	for (const group of plan.eslintGroups) {
		process.stdout.write(
			`eslint (changed files): ${group.name}: ${group.files.join(", ")}\n`
		);
	}
	const suites = plan.testGroups
		.filter((group) => group.files.length === 0)
		.map((group) => group.name);
	const tests = plan.testGroups.flatMap((group) =>
		group.files.map((file) => `${group.dir ? `${group.dir}/` : ""}${file}`)
	);
	process.stdout.write(`whole test suites: ${suites.join(", ") || "(none)"}\n`);
	process.stdout.write(`sibling tests: ${tests.join(", ") || "(none)"}\n`);
	process.stdout.write(`knip: ${plan.knip ? "yes" : "no"}\n`);
	process.stdout.write(
		`convex codegen drift: ${plan.codegen ? "yes" : "no"}\n`
	);
	if (plan.inertOnly) {
		process.stdout.write("only inert paths changed (docs, .agents, *.md)\n");
	}
};

const typecheckScope = (plan: CheckPlan): string =>
	plan.runAllPackages
		? "all packages (a root config file changed)"
		: `${plan.affectedPackages.join(", ")} + dependents`;

const lintScope = (plan: CheckPlan): string => {
	if (plan.lintAll) {
		return "all packages (a root or Biome config changed)";
	}
	return (
		plan.lintPackages.join(", ") || "(none; Biome on changed files covers it)"
	);
};

const STATUS_LABEL = {
	fail: "FAIL",
	pass: "pass",
	skip: "skip",
	warn: "WARN",
} as const;

const lineCount = (path: string): number =>
	readFileSync(path, "utf8").trimEnd().split("\n").length;

/** Never fails the run: an old long file you only touched still passes. */
const checkSuppressions = (root: string, files: string[]): StepResult => {
	const name = "biome suppressions (one rule each)";
	heading(name);
	const loose = reportLooseSuppressions(root, files);
	for (const entry of loose) {
		process.stdout.write(`  ${entry}\n`);
	}
	return {
		detail: loose.length > 0 ? `${loose.length} loose` : "",
		ms: 0,
		name,
		status: loose.length > 0 ? "fail" : "pass",
	};
};

const checkFileLength = (root: string, files: string[]): StepResult => {
	const name = `file length (over ${LONG_FILE_LINES} lines)`;
	heading(name);
	const long = findLongFiles(files, (file) => lineCount(join(root, file)));
	for (const { file, lines } of long) {
		process.stdout.write(`  ${lines}  ${file}\n`);
	}
	if (long.length > 0) {
		process.stdout.write(
			"  Split by screen area (apps/mobile/AGENTS.md, Feature shape) if this change grew it.\n"
		);
	}
	return {
		detail:
			long.length > 0 ? `${long.length} file(s) over` : "none over the limit",
		ms: 0,
		name,
		status: long.length > 0 ? "warn" : "pass",
	};
};

/** One line per step: status, time, name, detail. */
export const summaryLines = (steps: readonly StepResult[]): string[] =>
	steps.map((step) => {
		const time =
			step.status === "skip" || step.status === "warn"
				? ""
				: ` ${formatDuration(step.ms)}`;
		return `  ${STATUS_LABEL[step.status]}${time}  ${step.name}${step.detail ? ` - ${step.detail}` : ""}`;
	});

const printSummary = (lines: readonly string[], totalMs: number) => {
	writeHeading(`summary (${formatDuration(totalMs)})`);
	for (const line of lines) {
		process.stdout.write(`${line}\n`);
	}
	if (display.compact) {
		process.stdout.write(
			"\nNot covered locally: CI-only checks (--full lists them).\n"
		);
		return;
	}
	process.stdout.write("\nNot covered locally (CI only):\n");
	for (const item of CI_ONLY) {
		process.stdout.write(`  - ${item}\n`);
	}
};

/** Prints the stored pass for `key`, if there is one; returns whether it did. */
const answerFromCache = (root: string, key: string): boolean => {
	const cached = readPass(root, key);
	if (!cached) {
		return false;
	}
	writeHeading(`summary (cached from ${cached.at})`);
	for (const line of cached.summary) {
		process.stdout.write(`${line}\n`);
	}
	process.stdout.write(
		"\ncheck:changed passed (cached: nothing changed since that run; --no-cache to run again)\n"
	);
	return true;
};

/** Every planned step, in order. */
const runSteps = async (
	root: string,
	plan: CheckPlan
): Promise<StepResult[]> => {
	const steps: StepResult[] = [];
	steps.push(
		plan.biomeFiles.length > 0
			? await runBiome(root, plan.biomeFiles)
			: skip("biome check (changed files)", "no supported files")
	);
	steps.push(checkSuppressions(root, plan.biomeFiles));

	// Before check-types, so it typechecks against fresh generated types.
	if (plan.codegen) {
		steps.push(await runCodegen(root));
	}

	const turbo = turboArgs(plan);
	steps.push(
		turbo
			? await runTurbo(
					root,
					"turbo check-types (affected + dependents)",
					typecheckScope(plan),
					turbo
				)
			: skip("turbo check-types", "no workspace package changed")
	);

	const lint = turboLintArgs(plan);
	steps.push(
		lint
			? await runTurbo(root, "turbo lint (package-wide)", lintScope(plan), lint)
			: skip("turbo lint", lintScope(plan))
	);

	for (const group of plan.eslintGroups) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential on purpose so lint output does not interleave
		steps.push(await runEslintGroup(root, group));
	}

	if (plan.testGroups.length === 0) {
		steps.push(skip("tests", "no affected test suite or sibling test"));
	}
	for (const group of plan.testGroups) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential on purpose so test output does not interleave
		steps.push(await runTestGroup(root, group));
	}

	if (plan.knip) {
		steps.push(await runKnip(root));
	}

	steps.push(checkFileLength(root, plan.biomeFiles));
	return steps;
};

const main = async (): Promise<number> => {
	const start = performance.now();
	const options = parseArgs(
		process.argv.slice(2),
		process.stdout.isTTY === true
	);
	// --list exists to show the plan, so it always prints it whole.
	display.compact = options.compact && !options.listOnly;
	const root = findRepoRoot(process.cwd());
	const base = resolveBase(root, options.base);
	if (options.clean) {
		return await runClean(root, base.ref, process.argv.slice(2));
	}
	const untracked = listUntrackedFiles(root);
	const changed = listChangedFiles(root, base.sha, untracked);
	const packages = listWorkspacePackages(root);
	const exists = (file: string) => existsSync(join(root, file));
	const plan = planChecks(changed, packages, exists, {
		quick: options.quick,
	});

	printPlan(base, changed, plan);
	if (options.quick) {
		process.stdout.write(
			"--quick: sibling tests only. Run without it before reporting work done.\n"
		);
	}
	if (options.listOnly) {
		return 0;
	}
	if (changed.length === 0) {
		process.stdout.write("nothing changed since base\n");
		return 0;
	}

	// Taken before any step runs: a step that rewrites files (codegen) fails.
	const cacheKey = passKey(root, base.sha, untracked, [
		options.quick ? "quick" : "full suites",
		plan.codegen && hasConvexDeployment(root) ? "codegen" : "no codegen",
	]);
	if (!options.noCache && answerFromCache(root, cacheKey)) {
		return 0;
	}

	const steps = await runSteps(root, plan);

	const summary = summaryLines(steps);
	printSummary(summary, performance.now() - start);
	const failed = steps.some((step) => step.status === "fail");
	if (!failed) {
		writePass(root, { at: new Date().toISOString(), key: cacheKey, summary });
	}
	process.stdout.write(
		failed ? "\ncheck:changed FAILED\n" : "\ncheck:changed passed\n"
	);
	return failed ? 1 : 0;
};

if (import.meta.main) {
	try {
		process.exitCode = await main();
	} catch (error) {
		process.stderr.write(
			`check:changed: ${error instanceof Error ? error.message : String(error)}\n`
		);
		process.exitCode = 1;
	}
}
