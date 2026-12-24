import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { seedSession } from "./test/fixtures.helpers";
import { asNewUser } from "./test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "./test/mocks.helpers";

vi.mock("./lib/aggregates", () => aggregatesMock());
vi.mock("./revenuecat", () => revenuecatMock(false));

const DAY_MS = 86_400_000;

async function freeUserWithHistory() {
	const user = await asNewUser();
	const now = Date.now();
	const recent = await seedSession(user.root, user.profileId, {
		createdAt: now - 5 * DAY_MS,
		mirrorText: "recent",
	});
	const old = await seedSession(user.root, user.profileId, {
		createdAt: now - 60 * DAY_MS,
		mirrorText: "old",
	});
	return { now, old, recent, user };
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("free timeline window", () => {
	it("shows the window's sessions to a client sending its UTC day", async () => {
		const { now, recent, user } = await freeUserWithHistory();
		const day = Math.floor(now / DAY_MS) * DAY_MS;

		const timeline = await user.t.query(api.sessions.listForTimeline, {
			now: day,
			paginationOpts: { cursor: null, numItems: 10 },
		});
		const info = await user.t.query(api.sessions.getTimelineWindowInfo, {
			now: day,
		});

		expect(timeline.page.map((s) => s._id)).toEqual([recent]);
		expect(info.hasOlderSessions).toBe(true);
	});

	it.each([0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
		"doesn't move when a client sends an old now, or no real one: %s",
		async (now) => {
			const { recent, user } = await freeUserWithHistory();

			const timeline = await user.t.query(api.sessions.listForTimeline, {
				now,
				paginationOpts: { cursor: null, numItems: 10 },
			});
			const info = await user.t.query(api.sessions.getTimelineWindowInfo, {
				now,
			});

			expect(timeline.page.map((s) => s._id)).toEqual([recent]);
			expect(info.hasOlderSessions).toBe(true);
		}
	);
});
