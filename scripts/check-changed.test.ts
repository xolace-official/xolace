import { describe, expect, test } from "bun:test";

import {
	findOwningPackage,
	isInertPath,
	parseTurboFailures,
	pickBaseRef,
	planChecks,
	resolveTestFiles,
	siblingTestCandidates,
	turboArgs,
	turboLintArgs,
} from "./check-changed";
import type { WorkspacePackage } from "./lib/workspace";

const packages: WorkspacePackage[] = [
	{
		biomeOnlyLint: true,
		dir: "apps/web",
		eslintDirs: [],
		name: "@xolace/web",
		usesVitest: false,
	},
	{
		biomeOnlyLint: true,
		dir: "apps/mobile",
		eslintDirs: [],
		name: "@xolace/mobile",
		usesVitest: true,
	},
	{
		biomeOnlyLint: false,
		dir: "packages/backend",
		eslintDirs: ["convex"],
		name: "@xolace/backend",
		usesVitest: true,
	},
	{
		biomeOnlyLint: true,
		dir: "packages/ui",
		eslintDirs: [],
		name: "@xolace/ui",
		usesVitest: false,
	},
	{
		biomeOnlyLint: false,
		dir: "apps/cli",
		eslintDirs: [],
		name: "@xolace/cli",
		usesVitest: false,
	},
];

const existsIn =
	(files: string[]) =>
	(file: string): boolean =>
		files.includes(file);

describe("isInertPath", () => {
	test("markdown, .agents and root docs are inert", () => {
		expect(isInertPath("AGENTS.md")).toBe(true);
		expect(isInertPath("apps/web/AGENTS.md")).toBe(true);
		expect(isInertPath(".agents/rules/convex.md")).toBe(true);
		expect(isInertPath("docs/plan/workspace-migration-plan.md")).toBe(true);
		expect(isInertPath("docs/diagram.png")).toBe(true);
	});

	test("source, mdx content and nested docs apps are not inert", () => {
		expect(isInertPath("apps/web/src/app/page.tsx")).toBe(false);
		expect(isInertPath("apps/docs/content/docs/index.mdx")).toBe(false);
		expect(isInertPath("apps/docs/src/lib/source.ts")).toBe(false);
	});
});

describe("findOwningPackage", () => {
	test("maps a file to the package directory that contains it", () => {
		expect(findOwningPackage("apps/web/src/app/page.tsx", packages)?.name).toBe(
			"@xolace/web"
		);
		expect(
			findOwningPackage("packages/backend/convex/schema.ts", packages)?.name
		).toBe("@xolace/backend");
	});

	test("does not match on a shared name prefix", () => {
		expect(findOwningPackage("apps/website/x.ts", packages)).toBeUndefined();
	});
});

describe("siblingTestCandidates", () => {
	test("lists .test and .spec variants next to a source file", () => {
		const candidates = siblingTestCandidates("apps/mobile/src/lib/foo.ts");
		expect(candidates).toContain("apps/mobile/src/lib/foo.test.ts");
		expect(candidates).toContain("apps/mobile/src/lib/foo.test.tsx");
		expect(candidates).toContain("apps/mobile/src/lib/foo.spec.ts");
	});
});

describe("resolveTestFiles", () => {
	test("finds existing siblings and keeps changed tests that still exist", () => {
		const exists = existsIn([
			"packages/backend/convex/users.ts",
			"packages/backend/convex/users.test.ts",
			"apps/mobile/src/a.ts",
			"apps/mobile/src/b.test.tsx",
		]);
		const changed = [
			"packages/backend/convex/users.ts",
			"apps/mobile/src/a.ts",
			"apps/mobile/src/b.test.tsx",
			"apps/mobile/src/deleted.test.ts",
		];
		expect(resolveTestFiles(changed, exists)).toEqual([
			"apps/mobile/src/b.test.tsx",
			"packages/backend/convex/users.test.ts",
		]);
	});
});

describe("planChecks", () => {
	test("inert-only changes skip typecheck and tests", () => {
		const changed = ["AGENTS.md", ".agents/rules/testing.md"];
		const plan = planChecks(changed, packages, existsIn(changed));
		expect(plan.inertOnly).toBe(true);
		expect(plan.affectedPackages).toEqual([]);
		expect(plan.testGroups).toEqual([]);
		expect(turboArgs(plan)).toBeNull();
	});

	test("runs the whole suite of each affected vitest package, siblings elsewhere", () => {
		const files = [
			"apps/web/src/app/page.tsx",
			"apps/mobile/src/a.ts",
			"apps/mobile/src/a.test.ts",
			"scripts/check-changed.ts",
			"scripts/check-changed.test.ts",
		];
		const plan = planChecks(
			files.filter((f) => !f.includes(".test.")),
			packages,
			existsIn(files)
		);
		expect(plan.affectedPackages).toEqual(["@xolace/mobile", "@xolace/web"]);
		expect(plan.runAllPackages).toBe(false);
		expect(plan.testGroups).toEqual([
			{
				dir: "",
				files: ["scripts/check-changed.test.ts"],
				name: "(repo root)",
				runner: "bun",
			},
			{
				dir: "apps/mobile",
				files: [],
				name: "@xolace/mobile",
				runner: "vitest",
			},
		]);
		expect(turboArgs(plan)).toContain("--filter=...@xolace/web");
	});

	test("--quick runs only the tests beside changed files", () => {
		const files = ["apps/mobile/src/a.ts", "apps/mobile/src/a.test.ts"];
		const plan = planChecks(
			["apps/mobile/src/a.ts"],
			packages,
			existsIn(files),
			{
				quick: true,
			}
		);
		expect(plan.testGroups).toEqual([
			{
				dir: "apps/mobile",
				files: ["src/a.test.ts"],
				name: "@xolace/mobile",
				runner: "vitest",
			},
		]);
	});

	test("a mobile change with no test beside it still runs mobile's guard tests", () => {
		const changed = ["apps/mobile/src/features/x/dev/states.tsx"];
		const plan = planChecks(changed, packages, existsIn(changed));
		expect(plan.testGroups.map((group) => group.dir)).toEqual(["apps/mobile"]);
	});

	test("knip runs for mobile or knip.jsonc changes only", () => {
		const plan = (changed: string[]) =>
			planChecks(changed, packages, existsIn(changed));
		expect(plan(["apps/mobile/src/a.ts"]).knip).toBe(true);
		expect(plan(["knip.jsonc"]).knip).toBe(true);
		expect(plan(["apps/web/src/a.ts"]).knip).toBe(false);
		expect(plan(["apps/mobile/README.md"]).knip).toBe(false);
	});

	test("codegen drift runs for backend convex changes, generated files included", () => {
		const plan = (changed: string[]) =>
			planChecks(changed, packages, existsIn(changed));
		expect(plan(["packages/backend/convex/a.ts"]).codegen).toBe(true);
		expect(plan(["packages/backend/convex/_generated/api.d.ts"]).codegen).toBe(
			true
		);
		expect(plan(["packages/backend/scripts/seed.ts"]).codegen).toBe(false);
		expect(plan(["apps/mobile/src/a.ts"]).codegen).toBe(false);
	});

	test("a root config change widens to every package", () => {
		const changed = ["turbo.json"];
		const plan = planChecks(changed, packages, existsIn(changed));
		expect(plan.runAllPackages).toBe(true);
		expect(plan.knip).toBe(true);
		expect(plan.codegen).toBe(true);
		expect(plan.testGroups.map((group) => group.name)).toEqual([
			"@xolace/mobile",
			"@xolace/backend",
		]);
		const args = turboArgs(plan) ?? [];
		expect(args.some((arg) => arg.startsWith("--filter"))).toBe(false);
		const lint = turboLintArgs(plan) ?? [];
		expect(lint).toContain("lint");
		expect(lint.some((arg) => arg.startsWith("--filter"))).toBe(false);
	});

	test("a backend change typechecks its dependents and ESLints only the changed convex files", () => {
		const changed = [
			"packages/backend/convex/a.ts",
			"packages/backend/convex/gone.ts",
			"packages/backend/convex/notes.md",
			"packages/backend/scripts/seed.ts",
		];
		const plan = planChecks(
			changed,
			packages,
			existsIn(changed.filter((file) => !file.endsWith("gone.ts")))
		);
		expect(turboArgs(plan)).toContain("--filter=...@xolace/backend");
		expect(turboLintArgs(plan)).toBeNull();
		expect(plan.eslintGroups).toEqual([
			{
				dir: "packages/backend",
				files: ["convex/a.ts"],
				name: "@xolace/backend",
			},
		]);
	});

	test("a backend ESLint or tsconfig change lints the whole package instead", () => {
		for (const file of ["eslint.config.js", "tsconfig.json", "package.json"]) {
			const changed = [
				"packages/backend/convex/a.ts",
				`packages/backend/${file}`,
			];
			const plan = planChecks(changed, packages, existsIn(changed));
			expect(plan.lintPackages).toEqual(["@xolace/backend"]);
			expect(plan.eslintGroups).toEqual([]);
		}
	});
});

describe("plumbing helpers", () => {
	test("parseTurboFailures reads turbo's closing summary", () => {
		const output = [
			" Tasks:    3 successful, 4 total",
			"  Failed:    @xolace/backend#check-types",
			"  Failed:    @xolace/web#lint",
		].join("\n");
		expect(parseTurboFailures(output)).toEqual([
			"@xolace/backend#check-types",
			"@xolace/web#lint",
		]);
	});
});

describe("pickBaseRef", () => {
	const has =
		(refs: string[]) =>
		(ref: string): boolean =>
			refs.includes(ref);

	test("defaults to dev, preferring origin/dev over the local branch", () => {
		expect(
			pickBaseRef(has(["main", "origin/main", "dev", "origin/dev"])).ref
		).toBe("origin/dev");
		expect(pickBaseRef(has(["main", "origin/main", "dev"])).ref).toBe("dev");
	});

	test("--base wins and is never swapped for a default", () => {
		expect(pickBaseRef(has(["origin/dev", "v1.2.0"]), "v1.2.0").ref).toBe(
			"v1.2.0"
		);
		expect(() => pickBaseRef(has(["origin/dev"]), "nope")).toThrow("nope");
	});
});

describe("saved base", () => {
	const has = (refs: string[]) => (ref: string) => refs.includes(ref);

	test("a saved base wins over the defaults, --base wins over both", () => {
		const refs = has(["origin/dev", "origin/feat/x", "main"]);
		expect(pickBaseRef(refs, undefined, "origin/feat/x").ref).toBe(
			"origin/feat/x"
		);
		expect(pickBaseRef(refs, "main", "origin/feat/x").ref).toBe("main");
	});

	test("a saved base that no longer exists falls back to the defaults", () => {
		expect(pickBaseRef(has(["origin/dev"]), undefined, "gone")).toEqual({
			ref: "origin/dev",
			source: "default",
			staleSaved: "gone",
		});
		expect(
			pickBaseRef(has(["origin/feat/x"]), undefined, "origin/feat/x")
		).toEqual({ ref: "origin/feat/x", source: ".xolace/base" });
	});
});
