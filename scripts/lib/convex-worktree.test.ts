import { describe, expect, test } from "bun:test";

import {
	deploymentRefFor,
	envNames,
	parseConvexEnvLocal,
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

describe("deploymentRefFor", () => {
	test("slugs the worktree folder name", () => {
		expect(deploymentRefFor("/r/.claude/worktrees/Pieces Offline")).toBe(
			"dev/pieces-offline"
		);
		expect(deploymentRefFor("/r/wt/feat_x--y")).toBe("dev/feat-x--y");
		expect(deploymentRefFor("/r/wt/___")).toBe("dev/worktree");
		expect(deploymentRefFor(`/r/${"a".repeat(60)}`)).toBe(
			`dev/${"a".repeat(40)}`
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
	test("allows a dev deployment that is not the main worktree's", () => {
		expect(refuseDeployment("target", dev, "groovy-x-1")).toBeUndefined();
		expect(refuseDeployment("env source", dev, "groovy-x-1")).toBeUndefined();
	});

	test("refuses prod and preview deployments in either role", () => {
		for (const type of ["prod", "preview"]) {
			const facts = { name: "calm-fox-9", type };
			expect(refuseDeployment("target", facts, undefined)).toContain(type);
			expect(refuseDeployment("env source", facts, undefined)).toContain(type);
		}
	});

	test("refuses the main worktree's deployment as a target, not as a source", () => {
		expect(refuseDeployment("target", dev, dev.name)).toContain("main");
		expect(refuseDeployment("env source", dev, dev.name)).toBeUndefined();
	});
});

describe("envNames", () => {
	test("returns names only", () => {
		expect(envNames("A=1\nexport B='two'\n# C=3\n\nlower_d=4\n")).toEqual([
			"A",
			"B",
			"lower_d",
		]);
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
