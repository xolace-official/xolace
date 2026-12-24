import { describe, expect, test } from "bun:test";
import { definesConvexDeployment, planEnvLinks } from "./setup-worktree";

describe("env file discovery", () => {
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
