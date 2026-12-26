// @vitest-environment edge-runtime
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

beforeEach(() => {
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
});
afterEach(() => {
	vi.unstubAllEnvs();
});

it("tells a Xolacer with nothing set up yet from someone who isn't one", async () => {
	const user = await asNewUser(1);
	const standing = () => user.t.query(api.xolacers.myProfile.standing, {});
	expect(await standing()).toBeNull();

	await user.root.run((ctx) =>
		ctx.db.patch("users", user.userId, { isXolacer: true })
	);
	expect(await standing()).toEqual({
		paused: false,
		profileId: user.profileId,
		published: false,
	});

	await user.t.mutation(api.xolacers.myProfile.upsertMyProfile, {
		displayName: "River",
	});
	await user.t.mutation(api.xolacers.myProfile.setActive, { active: false });
	expect(await standing()).toMatchObject({ paused: true, published: false });
});
