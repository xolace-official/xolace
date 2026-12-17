// @vitest-environment edge-runtime
/**
 * Buying a credit gift (#1024): RevenueCat's pack webhook and the app's
 * post-purchase action, with RevenueCat's REST API stubbed. Failure modes:
 * a gift is recorded twice (a redelivered webhook, a second event, the action
 * then the webhook or the other way round); the giver's own balance is
 * credited; a transaction RevenueCat doesn't list for that customer, an
 * unknown product or a sandbox purchase in prod is recorded; the pack
 * catalogue grants a gift product to its giver; the giver can't find the
 * code and link again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { packEvent, postPack, stubRevenueCat } from "../credits/packs.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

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
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
// Account deletion's push teardown: the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const GIFT = "xolace_gift_credits_240";
const CODE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 6, 12));
	rc = stubRevenueCat();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const given = (user: SeededUser) => user.t.query(api.gifts.give.given, {});

const event = (
	user: SeededUser,
	id: string,
	transactionId = "txn_1",
	productId = GIFT
) => packEvent({ appUserId: user.profileId, id, productId, transactionId });

describe("a credit gift from the pack webhook (#1024)", () => {
	it("records one gift for the giver, with a code and its link", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });

		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);

		const gifts = await given(user);
		expect(gifts).toEqual([
			{
				claimed: false,
				code: expect.stringMatching(CODE),
				createdAt: Date.UTC(2026, 11, 6, 12),
				credits: 240,
				id: expect.any(String),
				kind: "credits",
				link: `https://www.xolaceinc.com/gift/${gifts[0]?.code}`,
			},
		]);
	});
});

const balance = (user: SeededUser) =>
	user.t.query(api.credits.balance.mine, { now: Date.now() });

const record = (user: SeededUser) =>
	user.t.action(api.gifts.give.recordPurchases, {});

describe("recording a gift once per store transaction (#1024)", () => {
	it("records nothing more for a redelivered webhook or a second event", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });

		await postPack(user, event(user, "evt_1"));
		const [gift] = await given(user);
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect((await postPack(user, event(user, "evt_2"))).status).toBe(200);

		expect(await given(user)).toEqual([gift]);
		// The redelivery didn't ask RevenueCat again.
		expect(rc.asked).toHaveLength(2);
	});

	it("records nothing more when the action comes after the webhook", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });

		await postPack(user, event(user, "evt_1"));
		expect(await record(user)).toEqual({ recorded: 0 });
		expect(await given(user)).toHaveLength(1);
	});

	it("records nothing more when the webhook comes after the action", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });

		expect(await record(user)).toEqual({ recorded: 1 });
		const [gift] = await given(user);
		expect(gift).toMatchObject({ credits: 240, kind: "credits" });

		expect(await record(user)).toEqual({ recorded: 0 });
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect(await given(user)).toEqual([gift]);
	});

	it("records once when the webhook and the action arrive together", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });
		const results = await Promise.allSettled([
			postPack(user, event(user, "evt_1")),
			record(user),
			postPack(user, event(user, "evt_1")),
			record(user),
		]);
		expect(results.every((r) => r.status === "fulfilled")).toBe(true);
		expect(await given(user)).toHaveLength(1);
	});

	it("gives each gift its own code, and each size its own credits", async () => {
		const user = await asNewUser();
		const bought = [
			["xolace_gift_credits_240", "txn_a"],
			["xolace_gift_credits_1200", "txn_b"],
			["xolace_gift_credits_3600", "txn_c"],
		] as const;
		for (const [productId, transactionId] of bought) {
			rc.buy(user.profileId, { productId, transactionId });
		}
		expect(await record(user)).toEqual({ recorded: 3 });

		const gifts = await given(user);
		expect(
			gifts.map((g) => g.credits).sort((a, b) => (a ?? 0) - (b ?? 0))
		).toEqual([240, 1200, 3600]);
		expect(new Set(gifts.map((g) => g.code)).size).toBe(3);
	});
});

describe("what buying a gift does to the giver (#1024)", () => {
	it("never changes the giver's credit balance", async () => {
		const user = await asNewUser();
		const before = await balance(user);
		rc.buy(user.profileId, {
			productId: "xolace_gift_credits_3600",
			transactionId: "txn_1",
		});
		rc.buy(user.profileId, {
			productId: "xolace_gift_credits_1200",
			transactionId: "txn_2",
		});

		await postPack(
			user,
			event(user, "evt_1", "txn_1", "xolace_gift_credits_3600")
		);
		await record(user);

		expect(await given(user)).toHaveLength(2);
		expect(await balance(user)).toEqual(before);
		expect(await user.t.query(api.credits.packs.bought, {})).toEqual({
			credits: 0,
		});
	});

	it("isn't granted by the pack catalogue", async () => {
		const { packCredits } = await import("../credits/config");
		for (const productId of [
			"xolace_gift_credits_240",
			"xolace_gift_credits_1200",
			"xolace_gift_credits_3600",
		]) {
			expect(packCredits(productId)).toBeUndefined();
		}
	});

	it("shows each giver only their own gifts, newest first", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });
		rc.buy(other.profileId, { productId: GIFT, transactionId: "txn_2" });
		await record(user);
		vi.setSystemTime(Date.UTC(2026, 11, 7, 12));
		rc.buy(user.profileId, {
			productId: "xolace_gift_credits_1200",
			transactionId: "txn_3",
		});
		await record(user);
		await record(other);

		expect((await given(user)).map((g) => g.credits)).toEqual([1200, 240]);
		expect((await given(other)).map((g) => g.credits)).toEqual([240]);
	});
});

describe("purchases that aren't recorded as gifts (#1024)", () => {
	it("doesn't record a transaction RevenueCat doesn't list for that customer", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		rc.buy(other.profileId, { productId: GIFT, transactionId: "txn_1" });
		rc.buy(user.profileId, {
			productId: GIFT,
			status: "refunded",
			transactionId: "txn_2",
		});

		// Not this customer's: maybe not listed yet, so RevenueCat retries.
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(503);
		// Listed but refunded: settled, no retry.
		expect((await postPack(user, event(user, "evt_2", "txn_2"))).status).toBe(
			200
		);
		expect(await record(user)).toEqual({ recorded: 0 });
		expect(await given(user)).toEqual([]);
		expect(await given(other)).toEqual([]);
	});

	it("doesn't record an unknown product as a gift", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, {
			productId: "xolace_gift_credits_999",
			transactionId: "txn_1",
		});
		expect(
			(
				await postPack(
					user,
					event(user, "evt_1", "txn_1", "xolace_gift_credits_999")
				)
			).status
		).toBe(200);
		expect(await record(user)).toEqual({ recorded: 0 });
		expect(rc.asked).toEqual([user.profileId]);
		expect(await given(user)).toEqual([]);
	});

	it("records App Store sandbox gifts, and Test Store ones only where the deployment allows them", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, {
			environment: "sandbox",
			productId: GIFT,
			transactionId: "txn_1",
		});
		rc.buy(user.profileId, {
			productId: GIFT,
			store: "test_store",
			transactionId: "txn_2",
		});
		const sandbox = packEvent({
			appUserId: user.profileId,
			environment: "SANDBOX",
			id: "evt_1",
			productId: GIFT,
			transactionId: "txn_1",
		});

		// Prod: no flag. TestFlight and App Review buy in the sandbox.
		expect((await postPack(user, sandbox)).status).toBe(200);
		expect(await given(user)).toHaveLength(1);
		expect(await record(user)).toEqual({ recorded: 0 });
		expect(await given(user)).toHaveLength(1);

		// Staging and dev.
		vi.stubEnv("REVENUECAT_ALLOW_TEST_STORE", "true");
		expect(await record(user)).toEqual({ recorded: 1 });
		expect(await given(user)).toHaveLength(2);
	});
});

describe("the action after a gift purchase (#1024)", () => {
	it("only ever asks about the caller's own app user id", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		rc.buy(other.profileId, { productId: GIFT, transactionId: "txn_1" });

		await expect(
			user.t.action(api.gifts.give.recordPurchases, {
				// @ts-expect-error the action takes no ids
				appUserId: other.profileId,
			})
		).rejects.toThrow();
		expect(await record(user)).toEqual({ recorded: 0 });
		expect(rc.asked).toEqual([user.profileId]);
		expect(await given(other)).toEqual([]);
	});

	it("refuses a caller who isn't signed in", async () => {
		const user = await asNewUser();
		await expect(
			user.root.action(api.gifts.give.recordPurchases, {})
		).rejects.toThrow();
		await expect(user.root.query(api.gifts.give.given, {})).rejects.toThrow();
		expect(rc.asked).toHaveLength(0);
	});

	it("doesn't record a pack as a gift, or a gift as a pack", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, {
			productId: "xolace_credits_240",
			transactionId: "txn_pack",
		});
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_gift" });

		expect(await record(user)).toEqual({ recorded: 1 });
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 240,
		});
		expect(await given(user)).toHaveLength(1);
		expect((await balance(user)).purchased).toBe(240);
	});
});

describe("gift codes (#1024)", () => {
	it("never gives two gifts the same code, even when the random draw repeats", async () => {
		const user = await asNewUser();
		const real = crypto.getRandomValues.bind(crypto);
		// The first three draws are identical: the second gift's first code clashes.
		let draws = 0;
		vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
			draws += 1;
			if (draws <= 3 && array instanceof Uint8Array) {
				return array.fill(7) as never;
			}
			return real(array as Uint8Array<ArrayBuffer>) as never;
		});
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });
		await record(user);
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_2" });
		expect(await record(user)).toEqual({ recorded: 1 });

		const codes = (await given(user)).map((g) => g.code);
		expect(codes).toHaveLength(2);
		expect(codes).toContain("9999-9999");
		expect(new Set(codes).size).toBe(2);
		vi.restoreAllMocks();
	});
});

describe("a giver's account deletion (#1024; the rest is #1033)", () => {
	/** Account deletion past its grace period, until the drain is done. */
	async function deleteAccount(user: SeededUser) {
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);
		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});
	}

	const giftByCode = (user: SeededUser, code: string) =>
		user.root.run((ctx) =>
			ctx.db
				.query("gifts")
				.withIndex("by_code", (q) => q.eq("code", code))
				.unique()
		);

	it("keeps the gift claimable, without naming its giver", async () => {
		vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });
		rc.buy(other.profileId, { productId: GIFT, transactionId: "txn_2" });
		await record(user);
		await record(other);
		const [mine] = await given(user);
		const [theirs] = await given(other);
		if (!(mine && theirs)) {
			throw new Error("both gifts should be recorded");
		}

		await deleteAccount(user);

		const kept = await giftByCode(user, mine.code);
		expect(kept).toMatchObject({ status: "unclaimed", transactionId: "txn_1" });
		expect(kept?.giverProfileId).toBeUndefined();
		// Someone else's gifts are untouched.
		expect(await given(other)).toEqual([theirs]);
		// The same store transaction is never recorded again, for anyone.
		const next = await asNewUser(3, user.root);
		rc.buy(next.profileId, { productId: GIFT, transactionId: "txn_1" });
		expect(await record(next)).toEqual({ recorded: 0 });
	});
});
