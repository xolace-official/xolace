import { describe, expect, test } from "bun:test";
import {
	BASE_PORTS,
	chooseBaseRef,
	definesConvexDeployment,
	envFileCandidates,
	PORT_SLOTS,
	parseSetupArgs,
	planBase,
	planEnvLinks,
	portSlotFor,
	portsForSlot,
} from "./setup-worktree";

const WORKTREE = "/repos/xolace/.claude/worktrees/agent-abc";

describe("port slots", () => {
	test("the main worktree keeps the default ports", () => {
		expect(portSlotFor(WORKTREE, true)).toBe(0);
		expect(portsForSlot(0)).toEqual({ ...BASE_PORTS });
	});

	test("ports never collide across slots or with another app's range", () => {
		const seen = new Map<number, string>();
		for (let slot = 0; slot <= PORT_SLOTS; slot += 1) {
			for (const [name, port] of Object.entries(portsForSlot(slot))) {
				expect(seen.get(port)).toBeUndefined();
				seen.set(port, `${name}@${slot}`);
			}
		}
		const { web } = portsForSlot(PORT_SLOTS);
		expect(web).toBeLessThan(BASE_PORTS.docs);
	});
});

describe("env file discovery", () => {
	test("links files missing here, skips present and Convex-pinning ones", () => {
		const inMain = new Set([
			"apps/web/.env",
			"apps/mobile/.env",
			"packages/backend/.env.local",
		]);
		const inWorktree = new Set(["apps/mobile/.env"]);
		const plan = planEnvLinks(
			envFileCandidates(["apps/mobile", "apps/web", "packages/backend"]),
			{
				definesConvexDeployment: (file) => file.startsWith("packages/backend"),
				inMain: (file) => inMain.has(file),
				inWorktree: (file) => inWorktree.has(file),
				isConvexCliFile: () => false,
			}
		);
		expect(plan.map(({ action, file }) => `${action} ${file}`)).toEqual([
			"skip apps/mobile/.env",
			"link apps/web/.env",
			"skip packages/backend/.env.local",
		]);
	});

	test("never links the env file the Convex CLI writes, even without a deployment yet", () => {
		const plan = planEnvLinks(["packages/backend/.env.local"], {
			definesConvexDeployment: () => false,
			inMain: () => true,
			inWorktree: () => false,
			isConvexCliFile: (file) => file === "packages/backend/.env.local",
		});
		expect(plan).toHaveLength(1);
		expect(plan[0]?.action).toBe("skip");
	});

	test("detects a CONVEX_DEPLOYMENT assignment, not a mention", () => {
		expect(definesConvexDeployment("CONVEX_DEPLOYMENT=dev:foo-123\n")).toBe(
			true
		);
		expect(
			definesConvexDeployment("# x\nexport CONVEX_DEPLOYMENT = dev:foo\n")
		).toBe(true);
		expect(definesConvexDeployment("CONVEX_URL=https://x.convex.cloud\n")).toBe(
			false
		);
		expect(
			definesConvexDeployment("NEXT_PUBLIC_CONVEX_DEPLOYMENT_NOTE=1\n")
		).toBe(false);
	});
});

describe("parseSetupArgs", () => {
	test("reads every flag", () => {
		expect(
			parseSetupArgs([
				"--skip-install",
				"--convex",
				"new",
				"--convex-env-from",
				"happy-otter-123",
				"--convex-expiration",
				"in 1 day",
				"--base",
				"feat/pieces",
			])
		).toEqual({
			base: "feat/pieces",
			convex: {
				envFrom: "happy-otter-123",
				expiration: "in 1 day",
				request: { kind: "new" },
			},
			skipInstall: true,
		});
		expect(parseSetupArgs(["--convex", "dev/x"]).convex.request).toEqual({
			kind: "select",
			ref: "dev/x",
		});
	});
});

describe("chooseBaseRef", () => {
	const has = (refs: string[]) => (ref: string) => refs.includes(ref);
	test("prefers the remote branch, then the local one", () => {
		expect(chooseBaseRef("feat/x", has(["origin/feat/x", "feat/x"]))).toBe(
			"origin/feat/x"
		);
		expect(chooseBaseRef("feat/x", has(["feat/x"]))).toBe("feat/x");
		expect(chooseBaseRef("feat/x", has([]))).toBeUndefined();
	});
});

describe("planBase", () => {
	const has = (refs: string[]) => (ref: string) => refs.includes(ref);
	test("resolves a branch, or clears with none", () => {
		expect(planBase("feat/x", has(["origin/feat/x"]))).toEqual({
			kind: "set",
			ref: "origin/feat/x",
		});
		expect(planBase("none", has([]))).toEqual({ kind: "clear" });
	});
});
