import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { clerkUserIdOf } from "../jobs/clerkUserDeletion";
import {
	asNewUser,
	asUnauthed,
	asUser,
	makeIdentity,
} from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { detachedToken } from "./reset";

vi.mock("../lib/aggregates", () => aggregatesMock());

beforeEach(() => vi.stubEnv("E2E_ENABLED", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("testing.reset.resetMe", () => {
	it("refuses unless E2E_ENABLED=1 is set on the deployment", async () => {
		vi.stubEnv("E2E_ENABLED", "");
		const { t } = await asNewUser();
		await expect(t.mutation(api.testing.reset.resetMe, {})).rejects.toThrow(
			"E2E reset is disabled"
		);
	});

	it("refuses an anonymous caller", async () => {
		await expect(
			asUnauthed().mutation(api.testing.reset.resetMe, {})
		).rejects.toThrow();
	});

	it("is a no-op for a caller with no account yet", async () => {
		await expect(
			asUser().mutation(api.testing.reset.resetMe, {})
		).resolves.toEqual({ reset: false });
	});

	it("gives the same identity a brand-new account on the next getOrCreate", async () => {
		const { t, root, userId } = await asNewUser();

		await expect(t.mutation(api.testing.reset.resetMe, {})).resolves.toEqual({
			reset: true,
		});
		const old = await root.run((ctx) => ctx.db.get("users", userId));
		expect(old?.accountStatus).toBe("deleted");
		expect(old?.tokenIdentifier).not.toContain(makeIdentity().subject);

		const fresh = await t.mutation(api.users.getOrCreate, {
			authProvider: "email",
		});
		expect(fresh).not.toBe(userId);
	});

	it("leaves another user's account alone", async () => {
		const first = await asNewUser(1);
		const second = await asNewUser(2, first.root);

		await second.t.mutation(api.testing.reset.resetMe, {});

		const kept = await first.root.run((ctx) =>
			ctx.db.get("users", first.userId)
		);
		expect(kept?.accountStatus).toBe("active");
	});
});

describe("detachedToken", () => {
	it("never names a Clerk user, so the purge keeps the test address's Clerk user", () => {
		expect(clerkUserIdOf(detachedToken("k17abc", 1))).toBeNull();
	});
});
