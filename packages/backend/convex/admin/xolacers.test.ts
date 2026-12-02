import { describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { asUnauthed, makeIdentity } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

describe("admin.xolacers.promoteXolacer", () => {
	it.each(["google", "apple", "email"] as const)(
		"finds a %s account by its Clerk id",
		async (authProvider) => {
			const root = asUnauthed();
			const userId = await root
				.withIdentity(makeIdentity(1))
				.mutation(api.users.getOrCreate, { authProvider });

			await expect(
				root.mutation(internal.admin.xolacers.promoteXolacer, {
					clerkUserId: makeIdentity(1).subject,
				})
			).resolves.toMatchObject({ isXolacer: true });
			const user = await root.run((ctx) => ctx.db.get("users", userId));
			expect(user?.isXolacer).toBe(true);
		}
	);

	it("refuses a Clerk id that never signed in", async () => {
		await expect(
			asUnauthed().mutation(internal.admin.xolacers.promoteXolacer, {
				clerkUserId: "user_nobody",
			})
		).rejects.toThrow("No user for Clerk id user_nobody");
	});
});
