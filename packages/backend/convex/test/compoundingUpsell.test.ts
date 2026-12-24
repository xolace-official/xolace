// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	scheduled,
	scheduledCalls,
	seedMetadata,
	seedSession,
} from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	revenuecatMock,
} from "./mocks.helpers";
import { must } from "./must.helpers";

const stub = vi.hoisted(() => ({ isPlus: false }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../revenuecat", () => revenuecatMock(() => stub.isPlus));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
	stub.isPlus = false;
});

afterEach(() => {
	vi.useRealTimers();
});

const DAY = 86_400_000;

async function seedReading(
	user: SeededUser,
	daysAgo: number,
	tags: string[],
	intensity: number
) {
	const sessionId = await seedSession(user.root, user.profileId, {
		confirmationState: "confirmed",
		createdAt: Date.now() - daysAgo * DAY,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		intensity,
		thematicTags: tags,
	});
}

async function compoundingWork(user: SeededUser, startedDaysAgo = 20) {
	for (let i = 0; i < 50; i++) {
		await seedReading(user, 120 - i * 2, ["work"], 4);
	}
	for (let d = 1; d <= 7; d++) {
		await seedReading(user, d + 0.5, ["work"], 10);
	}
	return await openStretch(user, startedDaysAgo);
}

const openStretch = (user: SeededUser, startedDaysAgo: number) =>
	user.root.run((ctx) =>
		ctx.db.insert("compounding_stretches", {
			anchorBaseline: 67,
			domain: "work",
			emotionalProfileId: user.profileId,
			startedAt: Date.now() - startedDaysAgo * DAY,
		})
	);

type Tonight = Partial<
	Pick<Doc<"sessions">, "kept" | "escalationTriggered" | "safeguardLevel">
> & {
	metaLevel?: Doc<"emotional_metadata">["safeguardLevel"];
};

async function tonight(user: SeededUser, over: Tonight = {}, daysAgo = 0) {
	const { metaLevel, ...session } = over;
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: Date.now() - daysAgo * DAY,
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		intensity: 8,
		thematicTags: ["work"],
		...(metaLevel ? { safeguardLevel: metaLevel } : {}),
	});
	return sessionId;
}

describe("the compounding upsell (#524)", () => {
	it.each<[string, Tonight]>([
		["elevated", { safeguardLevel: "elevated" }],
		["crisis", { safeguardLevel: "crisis" }],
		["crisis (Understanding)", { metaLevel: "crisis" }],
		["escalated", { escalationTriggered: true }],
		["burned", { kept: false }],
	])(
		"never shows after a %s session, at its end or on Insights",
		async (_, over) => {
			const user = await asNewUser();
			await compoundingWork(user);
			const sessionId = await tonight(user, over);
			expect(
				await user.t.query(api.compounding.upsell.get, { sessionId })
			).toBeNull();
			expect(await user.t.query(api.compounding.upsell.get, {})).toBeNull();
			expect(
				await user.t.query(api.compounding.upsell.get, {
					sessionId: await tonight(user),
				})
			).toBeNull();
			const [row] = await user.root.run((ctx) =>
				ctx.db.query("compounding_stretches").take(1)
			);
			expect(row.upsellShownAt).toBeUndefined();
		}
	);

	it("can't spend someone else's stretch, and never pushes", async () => {
		const owner = await asNewUser();
		await compoundingWork(owner);
		const upsell = must(
			await owner.t.query(api.compounding.upsell.get, {}),
			"the upsell"
		);
		const other = await asNewUser(2, owner.root);
		await other.t.mutation(api.compounding.upsell.markShown, upsell);
		expect(await owner.t.query(api.compounding.upsell.get, {})).toEqual(upsell);

		await owner.t.mutation(api.compounding.upsell.markShown, upsell);
		expect(
			scheduled(await scheduledCalls(owner.root), "notifications:schedule")
		).toBeUndefined();
	});
});
