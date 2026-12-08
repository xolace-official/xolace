/**
 * Checks only what changed since the merge-base with dev (or `--base <ref>`):
 *   1. Biome on changed files Biome understands.
 *   2. `turbo run check-types` for the packages that own changed files, plus
 *      everything that depends on them (`--filter=...<pkg>`): a backend change
 *      typechecks its clients, which is what guards the Convex contract.
 *   2b. `turbo run lint` only where step 1 doesn't already cover it: a package
 *      whose lint script is something else, or whose own package.json, Biome,
 *      ESLint or tsconfig changed. A root config change lints all.
 *   2c. ESLint on the changed files of a package whose lint is
 *      `biome check . && eslint <dirs>` (backend), in place of 2b. CI still
 *      runs ESLint over the whole package.
 *   3. Test files that sit next to changed source (`foo.ts` -> `foo.test.ts`)
 *      and changed test files, run through the owning package's runner.
 *   4. A warning (never a failure) for changed source files over 200 lines:
 *      `.tsx` anywhere, `.ts` in the client apps (`apps/`).
 *
 * Usage: bun run check:changed [--base <ref>] [--list]
 *   --base  compare against the merge-base with this ref instead. Default: the
 *           ref in `.xolace/base` (written by `setup:worktree --base`), else
 *           the first of origin/dev, dev, origin/main, main that exists. Work
 *           branches off dev, and dev runs far ahead of main between releases.
 *   --list  print the plan and exit without running anything.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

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
	"tests that are not siblings of a changed file (full `turbo run test`)",
	"Convex codegen drift (`convex codegen` + `git diff --exit-code`)",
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
	/** ESLint on changed files, for packages whose package-wide lint is skipped. */
	eslintGroups: EslintGroup[];
	inertOnly: boolean;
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

export const planChecks = (
	changed: readonly string[],
	packages: readonly WorkspacePackage[],
	exists: (file: string) => boolean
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
		eslintGroups: lintAll ? [] : planEslintGroups(packages, live, lint),
		inertOnly: changed.length > 0 && relevant.length === 0,
		lintAll,
		lintPackages: [...lint].sort(),
		runAllPackages,
		testGroups: groupTestsByPackage(
			resolveTestFiles(changed, exists),
			packages
		),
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

export const parseArgs = (
	argv: readonly string[]
): { base?: string; listOnly: boolean } => {
	const baseIndex = argv.indexOf("--base");
	const base = baseIndex === -1 ? undefined : argv[baseIndex + 1];
	if (baseIndex !== -1 && !base) {
		throw new Error("--base needs a git ref, e.g. --base origin/dev");
	}
	return { base, listOnly: argv.includes("--list") };
};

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

/** Committed since base + staged + unstaged (one diff vs. the work tree) + untracked. */
const listChangedFiles = (root: string, base: string): string[] => {
	const tracked = splitLines(git(["diff", "--name-only", base], root));
	const untracked = splitLines(
		git(["ls-files", "--others", "--exclude-standard"], root)
	);
	return [...new Set([...tracked, ...untracked])].sort();
};

interface RunResult {
	code: number;
	output: string;
}

const runCommand = (
	command: string,
	args: readonly string[],
	cwd: string
): Promise<RunResult> =>
	new Promise((resolve) => {
		const child = spawn(command, args, {
			cwd,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		const forward = (chunk: Buffer, sink: NodeJS.WriteStream) => {
			output += chunk.toString();
			sink.write(chunk);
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

const heading = (text: string) => {
	process.stdout.write(`\n=== ${text}\n`);
};

const timed = async (
	name: string,
	run: () => Promise<Omit<StepResult, "ms" | "name">>
): Promise<StepResult> => {
	heading(name);
	const start = performance.now();
	const result = await run();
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
		const { code } = await runCommand(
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
		return { detail: `${scope}; failed: ${failed}`, status: "fail" };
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
		const { code } = await runCommand(
			"bunx",
			["eslint", "--no-warn-ignored", ...group.files],
			join(root, group.dir)
		);
		return {
			detail: `${group.files.length} file(s)`,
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
		const { code } = await runCommand(command, args, join(root, group.dir));
		return {
			detail: group.files.join(", "),
			status: code === 0 ? "pass" : "fail",
		};
	});
};

const printPlan = (
	base: { ref: string; sha: string; source: string },
	changed: string[],
	plan: CheckPlan
) => {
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
	const tests = plan.testGroups.flatMap((group) =>
		group.files.map((file) => `${group.dir ? `${group.dir}/` : ""}${file}`)
	);
	process.stdout.write(`sibling tests: ${tests.join(", ") || "(none)"}\n`);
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

const printSummary = (steps: StepResult[], totalMs: number) => {
	heading(`summary (${formatDuration(totalMs)})`);
	for (const step of steps) {
		const time =
			step.status === "skip" || step.status === "warn"
				? ""
				: ` ${formatDuration(step.ms)}`;
		process.stdout.write(
			`  ${STATUS_LABEL[step.status]}${time}  ${step.name}${step.detail ? ` - ${step.detail}` : ""}\n`
		);
	}
	process.stdout.write("\nNot covered locally (CI only):\n");
	for (const item of CI_ONLY) {
		process.stdout.write(`  - ${item}\n`);
	}
};

const main = async (): Promise<number> => {
	const start = performance.now();
	const options = parseArgs(process.argv.slice(2));
	const root = findRepoRoot(process.cwd());
	const base = resolveBase(root, options.base);
	const changed = listChangedFiles(root, base.sha);
	const packages = listWorkspacePackages(root);
	const exists = (file: string) => existsSync(join(root, file));
	const plan = planChecks(changed, packages, exists);

	printPlan(base, changed, plan);
	if (options.listOnly) {
		return 0;
	}
	if (changed.length === 0) {
		process.stdout.write("nothing changed since base\n");
		return 0;
	}

	const steps: StepResult[] = [];
	steps.push(
		plan.biomeFiles.length > 0
			? await runBiome(root, plan.biomeFiles)
			: skip("biome check (changed files)", "no supported files")
	);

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
		steps.push(skip("tests", "no sibling or changed test files"));
	}
	for (const group of plan.testGroups) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential on purpose so test output does not interleave
		steps.push(await runTestGroup(root, group));
	}

	steps.push(checkFileLength(root, plan.biomeFiles));

	printSummary(steps, performance.now() - start);
	const failed = steps.some((step) => step.status === "fail");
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
