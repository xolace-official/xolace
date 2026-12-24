// @vitest-environment edge-runtime
import { makeFunctionReference } from "convex/server";
import { describe, expect, test } from "vitest";

import { asUnauthed, asUser, makeIdentity } from "../test/harness.helpers";

const PROBE = "lib/adminAuth.probes";
const adminSubjectQuery = makeFunctionReference<"query", Record<string, never>>(
	`${PROBE}:adminSubjectQuery`
);
const adminSubjectMutation = makeFunctionReference<
	"mutation",
	Record<string, never>
>(`${PROBE}:adminSubjectMutation`);
const adminSubjectAction = makeFunctionReference<
	"action",
	Record<string, never>
>(`${PROBE}:adminSubjectAction`);

const NOT_AUTHENTICATED = /not_authenticated|Not authenticated/;
const FORBIDDEN = /forbidden|Admin role required/;

describe("admin builders", () => {
	test("reject anonymous callers", async () => {
		const t = asUnauthed();
		await expect(t.query(adminSubjectQuery, {})).rejects.toThrow(
			NOT_AUTHENTICATED
		);
		await expect(t.mutation(adminSubjectMutation, {})).rejects.toThrow(
			NOT_AUTHENTICATED
		);
		await expect(t.action(adminSubjectAction, {})).rejects.toThrow(
			NOT_AUTHENTICATED
		);
	});

	test("reject signed-in users without the admin role", async () => {
		const t = asUser();
		await expect(t.query(adminSubjectQuery, {})).rejects.toThrow(FORBIDDEN);
		await expect(t.mutation(adminSubjectMutation, {})).rejects.toThrow(
			FORBIDDEN
		);
		await expect(t.action(adminSubjectAction, {})).rejects.toThrow(FORBIDDEN);
	});

	test("reject a role claim that is not exactly admin", async () => {
		const t = asUnauthed().withIdentity({
			...makeIdentity(),
			role: "Admin",
		});
		await expect(t.query(adminSubjectQuery, {})).rejects.toThrow(FORBIDDEN);
	});
});
