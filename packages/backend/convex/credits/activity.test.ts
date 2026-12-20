// @vitest-environment edge-runtime
import { Credits } from "@clipin/convex-credits";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { grantGoodwill } from "./credits";
import {
	packEvent,
	postPack,
	refundEvent,
	stubRevenueCat,
} from "./packs.helpers";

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
const MINUTE = 60 * 1000;
const PACK = "xolace_credits_1200";

const ENTITLEMENT = {
	entitlementId: "xolace-plus",
	isSandbox: false,
	sourceEventType: "INITIAL_PURCHASE",
};

let rc: ReturnType<typeof stubRevenueCat>;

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

const activity = async (user: SeededUser, limit?: number) =>
	(await user.t.query(api.credits.activity.mine, { limit })).map(
		({ credits, kind, pending }) => ({ credits, kind, pending })
	);

const later = (minutes = 1) => vi.setSystemTime(Date.now() + minutes * MINUTE);

describe("credit activity (#970)", () => {
	it("a weekly top-up from before the monthly allotment reads as a refill", async () => {
		const user = await asNewUser();
		await user.root.run(async (ctx) => {
			await new Credits(components.credits).grant(ctx, {
				amount: 600,
				key: `talk:${user.profileId}:week:2026-10-19`,
				owner: user.profileId,
				reason: "weekly talk time",
				reference: "2026-10-19",
			});
		});
		expect(await activity(user)).toEqual([
			{ credits: 600, kind: "refill", pending: false },
		]);
	});

	it("a talk is one entry of what it used, not its hold and give-back", async () => {
		const user = await asNewUser();
		later();
		await talkFor(user, 120);
		expect(await activity(user)).toEqual([
			{ credits: -120, kind: "talk", pending: false },
			{ credits: 300, kind: "refill", pending: false },
		]);
	});

	it("a talk across both buckets is still one entry", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		later();
		await talkFor(user, 400);
		const [latest] = await activity(user);
		expect(latest).toEqual({ credits: -400, kind: "talk", pending: false });
	});

	it("a talk not settled yet is pending, with what it holds", async () => {
		const user = await asNewUser();
		later();
		await startTalk(user);
		const [latest] = await activity(user);
		expect(latest).toEqual({ credits: -300, kind: "talk", pending: true });
	});

	it("a talk that cost nothing is left out", async () => {
		const user = await asNewUser();
		later();
		await talkFor(user, 5);
		expect(await activity(user)).toEqual([
			{ credits: 300, kind: "refill", pending: false },
		]);
	});

	it("names a pack, its refund and a goodwill grant, newest first", async () => {
		const user = await asNewUser();
		await refillNow(user);
		later();
		await buy(user, "txn_1");
		later();
		const res = await postPack(
			user,
			refundEvent({
				appUserId: user.profileId,
				id: "evt_refund_1",
				productId: PACK,
				transactionId: "txn_1",
			})
		);
		expect(res.status).toBe(200);
		later();
		await user.root.run((ctx) =>
			grantGoodwill(ctx, {
				credits: 600,
				grantId: "grant_1",
				profileId: user.profileId,
			})
		);
		expect(await activity(user)).toEqual([
			{ credits: 600, kind: "goodwill", pending: false },
			{ credits: -1200, kind: "packRefund", pending: false },
			{ credits: 1200, kind: "pack", pending: false },
			{ credits: 300, kind: "refill", pending: false },
		]);
	});

	it("a refund of a pack already spent still shows, taking nothing", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		later();
		await talkFor(user, 900);
		await talkFor(user, 600);
		later();
		const res = await postPack(
			user,
			refundEvent({
				appUserId: user.profileId,
				id: "evt_refund_1",
				productId: PACK,
				transactionId: "txn_1",
			})
		);
		expect(res.status).toBe(200);
		expect((await activity(user)).slice(0, 2)).toEqual([
			{ credits: 0, kind: "packRefund", pending: false },
			{ credits: -600, kind: "talk", pending: false },
		]);
	});

	it("a talk that ends the month after it started reads as what it used", async () => {
		const user = await asNewUser();
		await refillNow(user);
		later();
		const opening = await startTalk(user);
		vi.setSystemTime(Date.UTC(2026, 10, 1, 0, 1));
		await settle(user, opening, 60);
		expect(await activity(user)).toEqual([
			{ credits: -240, kind: "refill", pending: false },
			{ credits: 300, kind: "refill", pending: false },
			{ credits: -60, kind: "talk", pending: false },
			{ credits: 300, kind: "refill", pending: false },
		]);
	});

	it("a goodwill grant is given once per grant id", async () => {
		const user = await asNewUser();
		const give = () =>
			user.root.run((ctx) =>
				grantGoodwill(ctx, {
					credits: 600,
					grantId: "grant_1",
					profileId: user.profileId,
				})
			);
		await give();
		await give();
		const { purchased } = await user.t.query(api.credits.balance.mine, {
			now: Date.now(),
		});
		expect(purchased).toBe(600);
	});

	it("names Plus starting and ending", async () => {
		const user = await asNewUser();
		await refillNow(user);
		later();
		plus.on = true;
		await user.root.mutation(internal.premium.onEntitlementActivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
		});
		later();
		plus.on = false;
		await user.root.mutation(internal.premium.onEntitlementDeactivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
			sourceEventType: "EXPIRATION",
		});
		expect(await activity(user)).toEqual([
			{ credits: -1500, kind: "plusEnded", pending: false },
			{ credits: 1500, kind: "plusStarted", pending: false },
			{ credits: 300, kind: "refill", pending: false },
		]);
	});

	it("shows only the caller's own activity", async () => {
		const mine = await asNewUser(1);
		const theirs = await asNewUser(2, mine.root);
		await refillNow(mine);
		later();
		await buy(theirs, "txn_theirs");
		later();
		await talkFor(theirs, 60);
		expect(await activity(mine)).toEqual([
			{ credits: 300, kind: "refill", pending: false },
		]);
	});

	it("returns at most `limit` entries, the newest", async () => {
		const user = await asNewUser();
		for (const seconds of [30, 60, 90]) {
			later();
			await talkFor(user, seconds);
		}
		expect(await activity(user, 2)).toEqual([
			{ credits: -90, kind: "talk", pending: false },
			{ credits: -60, kind: "talk", pending: false },
		]);
	});

	it("never skips a newer entry for an older one when a bucket's movements run long", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		later();
		plus.on = true;
		await user.root.mutation(internal.premium.onEntitlementActivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
		});
		later();
		await talkFor(user, 60);
		for (let i = 0; i < 3; i++) {
			later();
			await refillNow(user); // two allotted movements each, then left out
		}
		expect(await activity(user, 2)).toEqual([
			{ credits: -60, kind: "talk", pending: false },
			{ credits: 1800, kind: "refill", pending: false },
		]);
	});

	it("refuses a signed-out caller", async () => {
		const user = await asNewUser();
		await expect(
			user.root.query(api.credits.activity.mine, {})
		).rejects.toThrow();
	});
});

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

async function buy(user: SeededUser, transactionId: string, productId = PACK) {
	rc.buy(user.profileId, { productId, transactionId });
	const res = await postPack(
		user,
		packEvent({
			appUserId: user.profileId,
			id: `evt_${transactionId}`,
			productId,
			transactionId,
		})
	);
	expect(res.status).toBe(200);
}

const refillNow = (user: SeededUser) => talkFor(user, 0);

async function talkFor(user: SeededUser, seconds: number) {
	const opening = await startTalk(user);
	later();
	await settle(user, opening, seconds);
}
