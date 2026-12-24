// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { insightsFor } from "./insightStore";

vi.mock("../lib/aggregates", () => aggregatesMock());

describe("compounding/insightStore with personal memory off", () => {
	it("hides saved insights and refuses new ones", async () => {
		const user = await asNewUser();
		const sessionId = await seedSession(user.root, user.profileId, {
			state: "completed",
		});
		await user.root.run((ctx) =>
			ctx.db.insert("steadiness_insights", {
				citedSessionIds: [sessionId],
				direction: "none",
				domains: ["work"],
				emotionalProfileId: user.profileId,
				kind: "relief",
				oldestCitedAt: 0,
				runAt: 1000,
				scoresAt: [50],
				text: "a",
				writtenAt: 1000,
			})
		);
		const shown = () =>
			user.root.run((ctx) =>
				insightsFor(
					ctx,
					user.profileId,
					new Map([["work", { band: 10, state: "unlocked", steadiness: 50 }]])
				)
			);
		expect(await shown()).toHaveLength(1);

		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		expect(await shown()).toEqual([]);
		const late = await user.root.mutation(
			internal.compounding.insightStore.save,
			{
				citedSessionIds: [sessionId],
				direction: "none",
				domains: ["work"],
				emotionalProfileId: user.profileId,
				kind: "relief",
				runAt: 2000,
				text: "b",
			}
		);
		expect(late).toMatch("personal memory is off");
	});
});
