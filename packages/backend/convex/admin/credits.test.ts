// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import {
	packEvent,
	postPack,
	refundEvent,
	stubRevenueCat,
} from "../credits/packs.helpers";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";

const CREDITS_ERROR = /credits/i;
const REQUEST_ERROR = /request/i;

const plus = vi.hoisted(() => ({ on: false }));

// The factories import the helpers themselves: `../credits/packs.helpers`
// sorts first and reaches `revenuecat` before a top-level import would run.
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...(await mocks()).rateLimiterMock(),
}));
vi.mock("../revenuecat", async () =>
	(await mocks()).revenuecatMock(() => plus.on)
);

const MID_OCT = Date.UTC(2026, 9, 21, 12);
const NOV_1 = Date.UTC(2026, 10, 1, 0, 30);
const ADMIN = 9;

const ENTITLEMENT = {
	entitlementId: "xolace-plus",
	isSandbox: false,
	sourceEventType: "INITIAL_PURCHASE",
};

let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	plus.on = false;
	rc = stubRevenueCat();
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const admin = (user: SeededUser) => asAdmin(ADMIN, user.root);

let requests = 0;
const grant = (
	user: SeededUser,
	args: { credits?: number; reason?: string; requestId?: string } = {}
) => {
	requests += 1;
	return admin(user).mutation(api.admin.credits.grantGoodwill, {
		credits: args.credits ?? 600,
		profileId: user.profileId,
		reason: args.reason ?? "Talk dropped twice on a bad connection",
		requestId: args.requestId ?? `req_${requests}`,
	});
};

const credits = async (user: SeededUser) => {
	const { allotted, purchased } = await user.t.query(api.credits.balance.mine, {
		now: Date.now(),
	});
	return { allotted, purchased };
};

describe("grantGoodwill", () => {
	it("lands in purchased credits and shows in the user's activity as goodwill", async () => {
		const user = await asNewUser();

		await grant(user, { credits: 600 });

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 600 });
		const activity = await user.t.query(api.credits.activity.mine, {});
		expect(activity[0]).toMatchObject({ credits: 600, kind: "goodwill" });
	});

	it("survives the monthly refill", async () => {
		const user = await asNewUser();
		await grant(user, { credits: 600 });

		vi.setSystemTime(NOV_1);

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 600 });
	});

	it("survives Plus starting and ending", async () => {
		const user = await asNewUser();
		await grant(user, { credits: 600 });

		plus.on = true;
		await user.root.mutation(internal.premium.onEntitlementActivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
		});
		plus.on = false;
		await user.root.mutation(internal.premium.onEntitlementDeactivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
			sourceEventType: "EXPIRATION",
		});

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 600 });
	});

	it("refuses credits that are not a whole number from 1 to the cap", async () => {
		const user = await asNewUser();

		for (const bad of [0, -60, 1.5, Number.NaN, 3601]) {
			await expect(grant(user, { credits: bad })).rejects.toThrow(
				CREDITS_ERROR
			);
		}
		await grant(user, { credits: 3600 });

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 3600 });
	});

	it("grants once for a double submit of the same request", async () => {
		const user = await asNewUser();

		const results = await Promise.allSettled([
			grant(user, { requestId: "req_same" }),
			grant(user, { requestId: "req_same" }),
		]);

		const granted = results.map((r) =>
			r.status === "fulfilled" ? r.value : r.reason
		);
		expect(granted.map((g) => g.duplicate).sort()).toEqual([false, true]);
		expect(new Set(granted.map((g) => g.grantId)).size).toBe(1);
		expect(await credits(user)).toEqual({ allotted: 300, purchased: 600 });
		expect(await grantRows(user)).toHaveLength(1);
	});

	it("refuses a request id reused for another user", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		await grant(user, { requestId: "req_same" });

		await expect(grant(other, { requestId: "req_same" })).rejects.toThrow(
			REQUEST_ERROR
		);
	});
});

const grantRows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("credit_goodwill_grants")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const PACK = "xolace_credits_240";

async function buy(user: SeededUser, transactionId: string, productId = PACK) {
	rc.buy(user.profileId, { productId, transactionId });
	const res = await postPack(
		user,
		packEvent({
			appUserId: user.profileId,
			id: `evt_buy_${transactionId}`,
			productId,
			transactionId,
		})
	);
	expect(res.status).toBe(200);
}

async function refund(
	user: SeededUser,
	transactionId: string,
	productId = PACK
) {
	const res = await postPack(
		user,
		refundEvent({
			appUserId: user.profileId,
			id: `evt_refund_${transactionId}`,
			productId,
			transactionId,
		})
	);
	expect(res.status).toBe(200);
}

describe("flaggedUsers", () => {
	it("lists users a second refunded pack flagged, newest flag first, with their refund count", async () => {
		const first = await asNewUser();
		const second = await asNewUser(2, first.root);
		const once = await asNewUser(3, first.root);
		for (const [user, txns] of [
			[first, ["a1", "a2", "a3"]],
			[second, ["b1", "b2"]],
			[once, ["c1"]],
		] as const) {
			for (const txn of txns) {
				await buy(user, txn);
			}
		}
		await refund(first, "a1");
		await refund(first, "a2");
		vi.setSystemTime(MID_OCT + 60_000);
		await refund(second, "b1");
		await refund(second, "b2");
		await refund(first, "a3");
		await refund(once, "c1");

		const flagged = await admin(first).query(
			api.admin.credits.flaggedUsers,
			{}
		);

		expect(flagged).toEqual([
			{ flaggedAt: MID_OCT + 60_000, profileId: second.profileId, refunds: 2 },
			{ flaggedAt: MID_OCT, profileId: first.profileId, refunds: 3 },
		]);
	});

	it("counts the gifts a giver had refunded with their packs (#1030)", async () => {
		const giver = await asNewUser();
		const GIFT = "xolace_gift_credits_240";
		await buy(giver, "p1");
		await buy(giver, "g1", GIFT);
		await refund(giver, "p1");
		await refund(giver, "g1", GIFT);

		expect(
			await admin(giver).query(api.admin.credits.flaggedUsers, {})
		).toEqual([{ flaggedAt: MID_OCT, profileId: giver.profileId, refunds: 2 }]);
	});
});
