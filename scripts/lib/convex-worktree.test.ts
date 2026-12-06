import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	BACKEND_DIR,
	DEFAULT_EXPIRATION,
	decideEnvCopy,
	deploymentRefFor,
	dropEnvEntries,
	isProjectRelative,
	parseConvexEnvLocal,
	parseNames,
	qualifyRef,
	readBackendEnv,
	refuseDeployment,
	resolveEnvSource,
	rewriteConvexUrls,
} from "./convex-worktree";

const CLI_FILE = `# Deployment used by \`npx convex dev\`
CONVEX_DEPLOYMENT=dev:happy-otter-123 # team: acme, project: app-1

CONVEX_URL=https://happy-otter-123.convex.cloud

CONVEX_SITE_URL=https://happy-otter-123.convex.site
`;

describe("parseConvexEnvLocal", () => {
	test("reads type, name, the inline team/project comment and URLs", () => {
		expect(parseConvexEnvLocal(CLI_FILE)).toEqual({
			name: "happy-otter-123",
			project: "app-1",
			siteUrl: "https://happy-otter-123.convex.site",
			team: "acme",
			type: "dev",
			url: "https://happy-otter-123.convex.cloud",
		});
	});

	test("reads a team/project comment on its own line and prefixed, quoted URLs", () => {
		const content = [
			"# team: acme, project: app-1",
			"CONVEX_DEPLOYMENT=prod:calm-fox-9",
			'VITE_CONVEX_URL="https://calm-fox-9.eu-west-1.convex.cloud"',
			"VITE_CONVEX_SITE_URL=https://calm-fox-9.eu-west-1.convex.site",
		].join("\n");
		expect(parseConvexEnvLocal(content)).toMatchObject({
			name: "calm-fox-9",
			project: "app-1",
			siteUrl: "https://calm-fox-9.eu-west-1.convex.site",
			team: "acme",
			type: "prod",
			url: "https://calm-fox-9.eu-west-1.convex.cloud",
		});
	});

	test("is undefined without a CONVEX_DEPLOYMENT line", () => {
		expect(parseConvexEnvLocal("FOO=bar\n")).toBeUndefined();
	});
});

const HASHED = /^dev\/([a-z0-9-]+)-([0-9a-f]{6})$/;

describe("deploymentRefFor", () => {
	test("slugs the worktree folder name and adds a path hash", () => {
		expect(
			HASHED.exec(deploymentRefFor("/r/.claude/worktrees/Pieces Offline"))?.[1]
		).toBe("pieces-offline");
		expect(HASHED.exec(deploymentRefFor("/r/wt/feat_x--y"))?.[1]).toBe(
			"feat-x--y"
		);
		expect(HASHED.exec(deploymentRefFor("/r/wt/___"))?.[1]).toBe("worktree");
		expect(HASHED.exec(deploymentRefFor(`/r/${"a".repeat(60)}`))?.[1]).toBe(
			"a".repeat(40)
		);
	});

	test("same folder name in different places gets different refs", () => {
		expect(deploymentRefFor("/a/fix-login")).not.toBe(
			deploymentRefFor("/b/fix-login")
		);
		expect(deploymentRefFor("/a/fix-login")).toBe(
			deploymentRefFor("/a/fix-login")
		);
	});
});

describe("qualifyRef", () => {
	const scope = { project: "app-1", team: "acme" };
	test("isProjectRelative", () => {
		expect(isProjectRelative("dev/x")).toBe(true);
		expect(isProjectRelative("happy-otter-123")).toBe(false);
		expect(isProjectRelative("t:p:dev/x")).toBe(false);
	});

	test("qualifies project-relative refs only", () => {
		expect(qualifyRef("dev/x", scope)).toBe("acme:app-1:dev/x");
		expect(qualifyRef("happy-otter-123", scope)).toBe("happy-otter-123");
		expect(qualifyRef("other:proj:dev/x", scope)).toBe("other:proj:dev/x");
		expect(qualifyRef("dev/x", undefined)).toBe("dev/x");
	});
});

describe("refuseDeployment", () => {
	const dev = { name: "happy-otter-123", type: "dev" };
	const none = new Map<string, string>();
	const taken = new Map([[dev.name, "/repos/xolace"]]);

	test("allows a dev deployment no other worktree uses", () => {
		expect(refuseDeployment("target", dev, none)).toBeUndefined();
		expect(refuseDeployment("env source", dev, none)).toBeUndefined();
	});

	test("refuses prod and preview deployments in either role", () => {
		for (const type of ["prod", "preview"]) {
			const facts = { name: "calm-fox-9", type };
			expect(refuseDeployment("target", facts, none)).toContain(type);
			expect(refuseDeployment("env source", facts, none)).toContain(type);
		}
	});

	test("refuses another worktree's deployment as a target, not as a source", () => {
		expect(refuseDeployment("target", dev, taken)).toContain("/repos/xolace");
		expect(refuseDeployment("env source", dev, taken)).toBeUndefined();
	});
});

describe("parseNames", () => {
	test("keeps only variable-name lines", () => {
		expect(parseNames("A\nB_2\n\n  C  \nnot a name\n")).toEqual([
			"A",
			"B_2",
			"C",
		]);
	});
});

describe("dropEnvEntries", () => {
	const PEM =
		"'-----BEGIN KEY-----\nAbCdEfGh12==\nTELEGRAM_BOT_TOKEN=lookalike\n-----END KEY-----'";
	const listing = [
		"API_KEY=one",
		`PEM_KEY=${PEM}`,
		"TELEGRAM_BOT_TOKEN=secret",
		"EMAIL_TEST_MODE=false",
		"Z=last",
	].join("\n");
	const names = [
		"API_KEY",
		"PEM_KEY",
		"TELEGRAM_BOT_TOKEN",
		"EMAIL_TEST_MODE",
		"Z",
	];

	test("drops whole entries and keeps multi-line values intact", () => {
		expect(
			dropEnvEntries(listing, names, ["TELEGRAM_BOT_TOKEN", "EMAIL_TEST_MODE"])
		).toBe(["API_KEY=one", `PEM_KEY=${PEM}`, "Z=last"].join("\n"));
	});

	test("drops nothing when nothing is excluded", () => {
		expect(dropEnvEntries(listing, names, [])).toBe(listing);
	});
});

describe("rewriteConvexUrls", () => {
	const urls = {
		siteUrl: "https://new-one-1.convex.site",
		url: "https://new-one-1.convex.cloud",
	};

	test("sets URL lines and keeps every other line", () => {
		const content = [
			"EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_x",
			"EXPO_PUBLIC_CONVEX_URL=https://old-1.convex.cloud",
			"export EXPO_PUBLIC_CONVEX_SITE_URL = https://old-1.convex.site",
			"NEXT_PUBLIC_CONVEX_URL_FALLBACK=keep",
			"",
		].join("\n");
		const result = rewriteConvexUrls(content, urls);
		expect(result.keys).toEqual([
			"EXPO_PUBLIC_CONVEX_URL",
			"EXPO_PUBLIC_CONVEX_SITE_URL",
		]);
		expect(result.content).toBe(
			[
				"EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_x",
				"EXPO_PUBLIC_CONVEX_URL=https://new-one-1.convex.cloud",
				"export EXPO_PUBLIC_CONVEX_SITE_URL = https://new-one-1.convex.site",
				"NEXT_PUBLIC_CONVEX_URL_FALLBACK=keep",
				"",
			].join("\n")
		);
	});

	test("leaves a file without Convex URLs alone", () => {
		expect(rewriteConvexUrls("FOO=1\n", urls)).toEqual({
			content: "FOO=1\n",
			keys: [],
		});
	});
});

describe("DEFAULT_EXPIRATION", () => {
	test("stays within the 5 days convex deployment create accepts", () => {
		expect(DEFAULT_EXPIRATION).toBe("in 5 days");
	});
});

describe("resolveEnvSource", () => {
	const mainEnv = { name: "groovy-mandrill-892", type: "dev" };
	const create = { kind: "new" } as const;

	test("a --convex run defaults to the main worktree's dev deployment", () => {
		expect(resolveEnvSource(undefined, create, mainEnv)).toEqual({
			kind: "default",
			ref: "groovy-mandrill-892",
		});
		expect(
			resolveEnvSource(undefined, { kind: "select", ref: "dev/x" }, mainEnv)
		).toEqual({ kind: "default", ref: "groovy-mandrill-892" });
	});

	test("an explicit --convex-env-from wins, with or without --convex", () => {
		expect(resolveEnvSource("happy-otter-123", create, mainEnv)).toEqual({
			kind: "explicit",
			ref: "happy-otter-123",
		});
		expect(resolveEnvSource("happy-otter-123", undefined, mainEnv)).toEqual({
			kind: "explicit",
			ref: "happy-otter-123",
		});
	});

	test("--convex-env-from none opts out", () => {
		const source = resolveEnvSource("none", create, mainEnv);
		expect(source.kind).toBe("skip");
		expect(source.kind === "skip" && source.reason).toContain("none");
	});

	test("without --convex there is nothing to default", () => {
		expect(resolveEnvSource(undefined, undefined, mainEnv)).toEqual({
			kind: "skip",
		});
	});

	test("falls back to no copy when main has no backend .env.local", () => {
		const source = resolveEnvSource(undefined, create, undefined);
		expect(source.kind).toBe("skip");
		expect(source.kind === "skip" && source.reason).toContain(
			"--convex-env-from <dev deployment>"
		);
	});

	test("never defaults to a non-dev deployment main points at", () => {
		const source = resolveEnvSource(undefined, create, {
			name: "calm-fox-9",
			type: "prod",
		});
		expect(source.kind).toBe("skip");
		expect(source.kind === "skip" && source.reason).toContain("prod");
	});
});

describe("decideEnvCopy", () => {
	const explicit = { kind: "explicit", ref: "happy-otter-123" } as const;
	const fallback = { kind: "default", ref: "groovy-mandrill-892" } as const;
	const noNames = () => [];
	const someNames = () => ["CLERK_JWT_ISSUER_DOMAIN"];

	test("an explicit source copies into this worktree's deployment, over existing vars", () => {
		expect(decideEnvCopy(explicit, "mine-1", true, someNames)).toEqual({
			copy: true,
		});
	});

	test("an explicit source refuses a deployment this worktree did not create", () => {
		expect(() => decideEnvCopy(explicit, "shared-1", false, noNames)).toThrow(
			"may be shared"
		);
	});

	test("the default fills an empty deployment this worktree created", () => {
		expect(decideEnvCopy(fallback, "mine-1", true, noNames)).toEqual({
			copy: true,
		});
	});

	test("the default leaves a deployment that already has env vars alone", () => {
		const decision = decideEnvCopy(fallback, "mine-1", true, someNames);
		expect(decision.copy).toBe(false);
		expect(!decision.copy && decision.reason).toContain(
			"--convex-env-from groovy-mandrill-892"
		);
	});

	test("the default skips, without throwing or listing, a deployment it did not create", () => {
		let listed = false;
		const decision = decideEnvCopy(fallback, "shared-1", false, () => {
			listed = true;
			return [];
		});
		expect(decision.copy).toBe(false);
		expect(listed).toBe(false);
	});
});

describe("readBackendEnv", () => {
	test("is undefined when the checkout has no backend .env.local", () => {
		const root = mkdtempSync(join(tmpdir(), "xolace-backend-env-"));
		try {
			expect(readBackendEnv(root)).toBeUndefined();
			mkdirSync(join(root, BACKEND_DIR), { recursive: true });
			writeFileSync(join(root, BACKEND_DIR, ".env.local"), CLI_FILE);
			expect(readBackendEnv(root)?.name).toBe("happy-otter-123");
		} finally {
			rmSync(root, { force: true, recursive: true });
		}
	});
});
