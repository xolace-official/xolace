import { describe, expect, test } from "bun:test";

import {
	deploymentRefFor,
	dropEnvEntries,
	isProjectRelative,
	parseConvexEnvLocal,
	parseNames,
	qualifyRef,
	refuseDeployment,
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
