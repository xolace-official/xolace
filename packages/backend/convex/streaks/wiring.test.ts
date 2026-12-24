// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	noopJob,
	posthogMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../jobs/profileStats", () => ({ updateAfterSession: noopJob() }));
vi.mock("../ai/reflectionAgent/trigger", () => ({
	onSessionComplete: noopJob(),
}));
vi.mock("../ai/paths/generate", () => ({ run: noopJob() }));

const logRows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("activity_log")
			.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);
const actions = async (user: SeededUser) =>
	(await logRows(user)).map((r) => r.actionType).sort();
const profile = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db.get("emotional_profiles", user.profileId)
	) as Promise<Doc<"emotional_profiles">>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("recordActivity wiring (#433)", () => {
	it("completePath logs reflect and moves the mirrored streak + lastSessionAt", async () => {
		const user = await asNewUser();
		const sessionId = await seedSession(user.root, user.profileId, {
			pathChosen: "solo",
			state: "path_in_progress",
		});
		await user.t.mutation(api.sessions.completePath, {
			pathCompleted: true,
			sessionId,
		});

		expect(await actions(user)).toEqual(["reflect"]);
		const p = await profile(user);
		expect(p.currentStreak).toBe(1);
		expect(p.longestStreak).toBe(1);
		expect(p.lastSessionAt).toBeDefined();
	});
});
