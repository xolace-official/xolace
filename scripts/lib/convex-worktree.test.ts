import { describe, expect, test } from "bun:test";

import {
	decideEnvCopy,
	deploymentRefFor,
	dropEnvEntries,
	parseConvexEnvLocal,
	qualifyRef,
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
});

describe("deploymentRefFor", () => {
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
