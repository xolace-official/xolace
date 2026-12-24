import { describe, expect, test } from "bun:test";

import {
	decideEnvCopy,
	refuseDeployment,
	resolveEnvSource,
} from "./convex-worktree";

describe("refuseDeployment", () => {
	const dev = { name: "happy-otter-123", type: "dev" };
	const none = new Map<string, string>();
	const taken = new Map([[dev.name, "/repos/xolace"]]);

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

describe("resolveEnvSource", () => {
	const create = { kind: "new" } as const;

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
