// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { internal } from "../../_generated/api";
import { seedSession } from "../../test/fixtures.helpers";
import { asNewUser } from "../../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	revenuecatMock,
} from "../../test/mocks.helpers";

const stub = vi.hoisted(() => ({ writeFails: false }));
vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../posthog", () => posthogMock());
vi.mock("../../revenuecat", () => revenuecatMock(true));
// The write's last step, once the slot is taken and the kindling is in.
vi.mock("../../paths/settingUp", async (orig) => ({
	...(await orig<typeof import("../../paths/settingUp")>()),
	clearSettingUp: () =>
		stub.writeFails
			? Promise.reject(new Error("write failed"))
			: Promise.resolve(),
}));

const rateLimiterModules = import.meta.glob(
	"../../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

describe("generateDb.write", () => {
	it("rolls the daily slot back when the write fails, so the retry is allowed", async () => {
		const { root, profileId } = await asNewUser();
		root.registerComponent(
			"rateLimiter",
			rateLimiterSchema,
			rateLimiterModules
		);
		const sessionId = await seedSession(root, profileId);
		const args = {
			emotionalProfileId: profileId,
			model: "m",
			modelVersion: "v",
			sessionId,
			settingUpAt: 1,
			twigs: [{ actionType: "breathe", order: 1, params: {}, why: "w" }],
		};

		stub.writeFails = true;
		await expect(
			root.mutation(internal.ai.paths.generateDb.write, args)
		).rejects.toThrow("write failed");
		stub.writeFails = false;

		await expect(
			root.mutation(internal.ai.paths.generateDb.write, args)
		).resolves.not.toBeNull();
		await expect(
			root.mutation(internal.ai.paths.generateDb.write, args)
		).resolves.toBeNull();
		expect(
			await root.run((ctx) => ctx.db.query("paths").take(10))
		).toHaveLength(1);
	});
});
