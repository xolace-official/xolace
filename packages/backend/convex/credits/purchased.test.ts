// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { packEvent, postPack, stubRevenueCat } from "./packs.helpers";

const plus = vi.hoisted(() => ({ on: false }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

const MID_OCT = Date.UTC(2026, 9, 21, 12);
const NOV_1 = Date.UTC(2026, 10, 1, 0, 30);
const HOUR = 60 * 60 * 1000;

let rc: ReturnType<typeof stubRevenueCat>;
let bought = 0;

beforeEach(() => {
	plus.on = false;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	rc = stubRevenueCat();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const credits = async (user: SeededUser) => {
	const { allotted, purchased, total } = await user.t.query(
		api.credits.balance.mine,
		{ now: Date.now() }
	);
	return { allotted, purchased, total };
};

async function buy(user: SeededUser, productId = "xolace_credits_1200") {
	bought += 1;
	const transactionId = `txn_${bought}`;
	rc.buy(user.profileId, { productId, transactionId });
	const res = await postPack(
		user,
		packEvent({
			appUserId: user.profileId,
			id: `evt_${bought}`,
			productId,
			transactionId,
		})
	);
	expect(res.status).toBe(200);
}

const startTalk = (user: SeededUser) =>
	user.t.mutation(internal.talk.session.start, {
		secret: crypto.randomUUID(),
		startedAt: Date.now(),
	});

const settle = (
	user: SeededUser,
	{ sessionId, talkKey }: { sessionId: string; talkKey: string },
	durationS: number
) =>
	user.root.mutation(internal.talk.time.settle, {
		conversationId: `conv_${talkKey}`,
		durationS,
		talk: { sessionId, talkKey },
	});

const ENTITLEMENT = {
	entitlementId: "xolace-plus",
	isSandbox: false,
	sourceEventType: "INITIAL_PURCHASE",
};

describe("a talk holds allotted credits first, then purchased (#968)", () => {
	it("a hold spans both buckets and settles allotted first", async () => {
		const user = await asNewUser();
		await buy(user);
		const opening = await startTalk(user);
		expect(opening.ceilingS).toBe(900);
		expect(await credits(user)).toEqual({
			allotted: 0,
			purchased: 600,
			total: 600,
		});

		await settle(user, opening, 400);
		expect(await credits(user)).toEqual({
			allotted: 0,
			purchased: 1100,
			total: 1100,
		});
	});

	it("with only purchased credits left, a free user still talks", async () => {
		const user = await asNewUser();
		await buy(user);
		await settle(user, await startTalk(user), 300);
		const opening = await startTalk(user);
		expect(opening.ceilingS).toBe(900);
		await settle(user, opening, 100);
		expect(await credits(user)).toEqual({
			allotted: 0,
			purchased: 1100,
			total: 1100,
		});
	});
});

describe("purchased credits never expire (#968)", () => {
	it("the monthly refill leaves them alone", async () => {
		const user = await asNewUser();
		await buy(user);
		await settle(user, await startTalk(user), 600);
		vi.setSystemTime(NOV_1);
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 900,
			total: 1200,
		});
	});

	it("Plus starting and ending changes only allotted credits", async () => {
		const user = await asNewUser();
		await buy(user);
		plus.on = true;
		await user.root.mutation(internal.premium.onEntitlementActivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
		});
		expect(await credits(user)).toEqual({
			allotted: 1800,
			purchased: 1200,
			total: 3000,
		});
		plus.on = false;
		await user.root.mutation(internal.premium.onEntitlementDeactivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
			sourceEventType: "EXPIRATION",
		});
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 1200,
			total: 1500,
		});
	});

	it("a hold from last month forfeits its allotted part but charges purchased only what was used", async () => {
		const user = await asNewUser();
		await buy(user);
		const opening = await startTalk(user);
		vi.setSystemTime(NOV_1);
		await settle(user, opening, 400);
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 1100,
			total: 1400,
		});
	});

	it("a hold from last month the sweep releases gives purchased credits back whole", async () => {
		const user = await asNewUser();
		await buy(user);
		await startTalk(user);
		vi.setSystemTime(NOV_1 + 3 * HOUR);
		await user.root.mutation(internal.talk.time.sweep, {});
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 1200,
			total: 1500,
		});
	});
});
