// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const SECOND = 1000;

const pin = (user: SeededUser, achievementId: string, pinned = true) => {
	vi.advanceTimersByTime(SECOND);
	return user.t.mutation(api.achievements.pins.setPinned, {
		achievementId,
		pinned,
	});
};
const detail = (user: SeededUser, achievementId: string) =>
	user.t.query(api.achievements.display.get, { achievementId });

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 10, 3, 12));
});
afterEach(() => vi.useRealTimers());

describe("setPinned", () => {
	it("only touches the caller's own badges", async () => {
		const user = await asNewUser(1);
		const other = await asNewUser(2, user.root);

		await pin(user, "joined");

		expect((await detail(other, "joined"))?.pinned).toBe(false);
	});
});
