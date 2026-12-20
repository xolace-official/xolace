// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { allScheduledCalls, expectCode } from "./fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	asUserWithStatus,
	makeIdentity,
} from "./harness.helpers";
import { aggregatesMock, noopJob } from "./mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

vi.mock("../streamSetup", async (orig) => ({
	...(await orig<typeof import("../streamSetup")>()),
	addToXolaceChannel: noopJob(),
}));

describe("users.getOrCreate", () => {
	it("an already-active user hitting getOrCreate again does not re-schedule or error", async () => {
		const user = await asNewUser();

		await expect(
			user.t.mutation(api.users.getOrCreate, { authProvider: "google" })
		).resolves.toBe(user.userId);

		const calls = (await allScheduledCalls(user.root)).filter((c) =>
			c.name.endsWith("streamSetup:addToXolaceChannel")
		);
		expect(calls).toHaveLength(1);
	});

	it("the grace-period reactivation path also schedules the add, without erroring", async () => {
		const user = await asUserWithStatus("deleted");

		const reactivated = await user.t.mutation(api.users.getOrCreate, {
			authProvider: "google",
		});
		expect(reactivated).toBe(user.userId);

		const calls = (await allScheduledCalls(user.root)).filter((c) =>
			c.name.endsWith("streamSetup:addToXolaceChannel")
		);
		expect(calls).toHaveLength(2);
		expect(calls.every((c) => c.args.profileId === user.profileId)).toBe(true);
	});
});

describe("users.getMe", () => {
	it("throws user_not_found for a Clerk account that never onboarded", async () => {
		const t = asUnauthed().withIdentity(makeIdentity(99));
		await expectCode(() => t.query(api.users.getMe, {}), "user_not_found");
	});
});
