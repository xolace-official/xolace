// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { must } from "../test/must.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
let plus = false;
vi.mock("../revenuecat", () => revenuecatMock(() => plus));

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 8, 12);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	plus = false;
});

async function seed(
	user: SeededUser,
	daysAgo: number,
	tags: string[],
	intensity = 5
) {
	const at = NOW - daysAgo * DAY;
	const sessionId = await seedSession(user.root, user.profileId, {
		confirmationState: "confirmed",
		createdAt: at,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		createdAt: at,
		intensity,
		primaryEmotion: "anxiety",
		thematicTags: tags,
	});
	return sessionId;
}

const read = (user: SeededUser) =>
	user.t.query(api.compounding.insights.freeView, { now: Date.now() });

describe("compounding/insights.freeView", () => {
	it("shows a rounded overall at two unlocked, and no per-domain number", async () => {
		const user = await asNewUser();
		for (const d of [0, 1, 2]) {
			await seed(user, d, ["work"], 4);
			await seed(user, d, ["sleep"], 7);
		}
		const out = await read(user);
		expect(Number.isInteger(out.overall)).toBe(true);
		expect(out.overall).toBe(Math.round((100 - 300 / 9 + (100 - 600 / 9)) / 2));
		for (const d of out.domains) {
			expect(Object.keys(d).sort()).toEqual(["domain", "lastSeenAt", "state"]);
		}
	});
});

describe("compounding/insights.plusView", () => {
	const readPlus = (user: SeededUser) =>
		user.t.query(api.compounding.insights.plusView, { now: Date.now() });

	it("is null without Xolace+, and again after a lapse", async () => {
		const user = await asNewUser();
		for (const d of [0, 1, 2]) {
			await seed(user, d, ["work"]);
		}
		expect(await readPlus(user)).toBeNull();
		plus = true;
		expect(await readPlus(user)).not.toBeNull();
		plus = false;
		expect(await readPlus(user)).toBeNull();
		expect((await read(user)).domains).toHaveLength(1);
	});

	it("shows numbers, the usual once settled, and last week's trend straight after upgrading", async () => {
		const user = await asNewUser();
		for (const d of [30, 25, 20, 15, 10]) {
			await seed(user, d, ["work"], 4);
		}
		await seed(user, 1, ["work"], 8);
		for (const d of [0, 1, 2]) {
			await seed(user, d, ["sleep"], 6);
		}
		await seed(user, 0, ["family"]);
		plus = true;
		const out = must(await readPlus(user), "the Plus view");
		const [work, health, family] = out.domains;

		expect(work).toMatchObject({ domain: "work", state: "settled" });
		expect(Number.isInteger(work.steadiness)).toBe(true);
		expect(Number.isInteger(work.baseline)).toBe(true);
		expect(work.trend).toBeLessThan(0);

		expect(health).toMatchObject({
			baseline: null,
			domain: "health",
			state: "unlocked",
			trend: null,
		});
		expect(health.steadiness).toBe(Math.round(100 - 500 / 9));

		expect(family).toMatchObject({
			baseline: null,
			state: "warming",
			steadiness: null,
			trend: null,
		});
		expect(out.overallTrend).toBeNull();
		expect(out.overall).toBe((await read(user)).overall);
	});
});
