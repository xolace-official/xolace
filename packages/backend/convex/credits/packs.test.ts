// @vitest-environment edge-runtime
/**
 * Buying a credit pack (#968): RevenueCat's pack webhook and the app's claim,
 * with RevenueCat's REST API stubbed. Failure modes: a pack is granted twice
 * (a redelivered webhook, a second event for one transaction, a claim then
 * the webhook); a transaction RevenueCat doesn't list for that customer is
 * granted; a bad Authorization header is let in; a sandbox purchase is
 * granted in prod, or refused on staging; an unknown product is granted; the
 * claim reads someone else's purchases.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { packEvent, postPack, stubRevenueCat } from "./packs.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(false));

const PACK = "xolace_credits_240";
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 9, 21, 12));
	rc = stubRevenueCat();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const credits = (user: SeededUser) =>
	user.t.query(api.credits.balance.mine, { now: Date.now() });

const purchased = async (user: SeededUser) => (await credits(user)).purchased;

const event = (user: SeededUser, id: string, transactionId = "txn_1") =>
	packEvent({ appUserId: user.profileId, id, productId: PACK, transactionId });

describe("the pack webhook (#968)", () => {
	it("grants a verified pack to purchased credits, once", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });

		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect(await credits(user)).toMatchObject({
			allotted: 300,
			purchased: 240,
			talkMinutes: 9,
			total: 540,
		});

		// The same event redelivered, then another event for the same transaction.
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect((await postPack(user, event(user, "evt_2"))).status).toBe(200);
		expect(await purchased(user)).toBe(240);
		// The redelivery didn't ask RevenueCat again.
		expect(rc.asked).toHaveLength(2);
	});

	it("grants each pack in the catalogue its own credits", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, {
			productId: "xolace_credits_1200",
			transactionId: "txn_a",
		});
		rc.buy(user.profileId, {
			productId: "xolace_credits_3600",
			transactionId: "txn_b",
		});
		for (const [id, productId, transactionId] of [
			["evt_a", "xolace_credits_1200", "txn_a"],
			["evt_b", "xolace_credits_3600", "txn_b"],
		] as const) {
			await postPack(
				user,
				packEvent({ appUserId: user.profileId, id, productId, transactionId })
			);
		}
		expect(await purchased(user)).toBe(4800);
	});

	it("doesn't grant a transaction RevenueCat doesn't list for that customer", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		// Bought by someone else, and a refunded one of this user's own.
		rc.buy(other.profileId, { productId: PACK, transactionId: "txn_1" });
		rc.buy(user.profileId, {
			productId: PACK,
			status: "refunded",
			transactionId: "txn_2",
		});

		// Not this customer's: maybe not listed yet, so RevenueCat retries.
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(503);
		// Listed but refunded: settled, no retry.
		expect((await postPack(user, event(user, "evt_2", "txn_2"))).status).toBe(
			200
		);
		expect(await purchased(user)).toBe(0);
		expect(await purchased(other)).toBe(0);
	});

	it("finds a pack past the first page of the customer's purchases", async () => {
		const user = await asNewUser();
		rc.pageSize(2);
		for (const n of [1, 2, 3, 4]) {
			rc.buy(user.profileId, { productId: PACK, transactionId: `txn_${n}` });
		}

		expect((await postPack(user, event(user, "evt_4", "txn_4"))).status).toBe(
			200
		);
		expect(await purchased(user)).toBe(240);
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 720,
		});
	});

	it("knows a pack by its store identifier, not RevenueCat's product id", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		// The webhook names the store product; the REST list names RevenueCat's
		// own id for it, which the grant has to look up.
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect(await purchased(user)).toBe(240);
	});

	it("asks for a retry while the transaction isn't listed yet, and grants once it is", async () => {
		const user = await asNewUser();
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(503);
		expect(await purchased(user)).toBe(0);

		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect(await purchased(user)).toBe(240);
	});

	it("rejects a missing or wrong Authorization header", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		expect((await postPack(user, event(user, "evt_1"), null)).status).toBe(401);
		expect((await postPack(user, event(user, "evt_1"), "wrong")).status).toBe(
			401
		);
		expect(rc.asked).toHaveLength(0);
		expect(await purchased(user)).toBe(0);
	});

	it("rejects every post when no secret is set here", async () => {
		const user = await asNewUser();
		vi.stubEnv("REVENUECAT_PACKS_WEBHOOK_AUTH", "");
		expect((await postPack(user, event(user, "evt_1"), "")).status).toBe(401);
	});

	it("grants App Store sandbox purchases, and Test Store ones only where the flag allows them", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, {
			environment: "sandbox",
			productId: PACK,
			transactionId: "txn_1",
		});
		rc.buy(user.profileId, {
			productId: PACK,
			store: "test_store",
			transactionId: "txn_2",
		});
		const sandbox = (id: string) =>
			packEvent({
				appUserId: user.profileId,
				environment: "SANDBOX",
				id,
				productId: PACK,
				transactionId: "txn_1",
			});
		const testStore = (id: string) =>
			packEvent({
				appUserId: user.profileId,
				id,
				productId: PACK,
				store: "TEST_STORE",
				transactionId: "txn_2",
			});

		// Prod: no flag. TestFlight and App Review buy in the sandbox.
		expect((await postPack(user, sandbox("evt_1"))).status).toBe(200);
		expect((await postPack(user, testStore("evt_2"))).status).toBe(200);
		expect(await purchased(user)).toBe(240);
		expect(rc.asked).toHaveLength(1);

		// Staging and dev.
		vi.stubEnv("REVENUECAT_ALLOW_TEST_STORE", "true");
		await postPack(user, testStore("evt_3"));
		expect(await purchased(user)).toBe(480);
	});

	it("ignores unknown products and other event types", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, {
			productId: "xolace_plus",
			transactionId: "txn_1",
		});
		const unknown = packEvent({
			appUserId: user.profileId,
			id: "evt_1",
			productId: "xolace_plus",
			transactionId: "txn_1",
		});
		const renewal = packEvent({
			appUserId: user.profileId,
			id: "evt_2",
			productId: PACK,
			transactionId: "txn_1",
			type: "RENEWAL",
		});
		expect((await postPack(user, unknown)).status).toBe(200);
		expect((await postPack(user, renewal)).status).toBe(200);
		expect((await postPack(user, { hello: "world" })).status).toBe(200);
		expect(rc.asked).toHaveLength(0);
		expect(await purchased(user)).toBe(0);
	});

	it("ignores an app user id that isn't a profile here", async () => {
		const user = await asNewUser();
		const stranger = packEvent({
			appUserId: "$RCAnonymousID:abc",
			id: "evt_1",
			productId: PACK,
			transactionId: "txn_1",
		});
		expect((await postPack(user, stranger)).status).toBe(200);
		expect(rc.asked).toHaveLength(0);
	});

	it("asks for a retry when RevenueCat can't answer, and grants on it", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		rc.down(500);
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(503);
		expect(await purchased(user)).toBe(0);

		rc.down(0);
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect(await purchased(user)).toBe(240);
	});

	it("records each grant by its transaction, for a refund to find (#969)", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		await postPack(user, event(user, "evt_1"));
		const grants = await user.root.run((ctx) =>
			ctx.db
				.query("credit_pack_grants")
				.withIndex("by_transactionId", (q) => q.eq("transactionId", "txn_1"))
				.collect()
		);
		expect(grants).toEqual([
			expect.objectContaining({
				credits: 240,
				emotionalProfileId: user.profileId,
				eventId: "evt_1",
				productId: PACK,
				source: "webhook",
			}),
		]);
	});
});

describe("the claim after a purchase (#968)", () => {
	it("grants the caller's verified packs, and the webhook after it grants nothing more", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });

		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 240,
		});
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 0,
		});
		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect(await purchased(user)).toBe(240);
	});

	it("after the webhook, grants nothing more", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		await postPack(user, event(user, "evt_1"));
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 0,
		});
		expect(await purchased(user)).toBe(240);
	});

	it("only ever asks about the caller's own app user id", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		rc.buy(other.profileId, { productId: PACK, transactionId: "txn_1" });

		await expect(
			// @ts-expect-error the claim takes no ids
			user.t.action(api.credits.packs.claim, { appUserId: other.profileId })
		).rejects.toThrow();
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 0,
		});
		expect(rc.asked).toEqual([user.profileId]);
		expect(await purchased(other)).toBe(0);
	});

	it("follows the Test Store rule too", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, {
			environment: "sandbox",
			productId: PACK,
			transactionId: "txn_1",
		});
		rc.buy(user.profileId, {
			productId: PACK,
			store: "test_store",
			transactionId: "txn_2",
		});
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 240,
		});
		vi.stubEnv("REVENUECAT_ALLOW_TEST_STORE", "true");
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 240,
		});
	});

	it("grants once when the webhook and the claim arrive together", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		const results = await Promise.allSettled([
			postPack(user, event(user, "evt_1")),
			user.t.action(api.credits.packs.claim, {}),
			postPack(user, event(user, "evt_1")),
			user.t.action(api.credits.packs.claim, {}),
		]);
		expect(results.every((r) => r.status === "fulfilled")).toBe(true);
		expect(await purchased(user)).toBe(240);
	});

	it("refuses a caller who isn't signed in", async () => {
		const user = await asNewUser();
		await expect(
			user.root.action(api.credits.packs.claim, {})
		).rejects.toThrow();
		expect(rc.asked).toHaveLength(0);
	});
});

describe("the credits a person's packs have brought (#968)", () => {
	const bought = (user: SeededUser) =>
		user.t.query(api.credits.packs.bought, {});

	it("counts every pack granted to the caller, and only those", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		expect(await bought(user)).toEqual({ credits: 0 });

		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		rc.buy(user.profileId, {
			productId: "xolace_credits_1200",
			transactionId: "txn_2",
		});
		rc.buy(other.profileId, { productId: PACK, transactionId: "txn_3" });
		await user.t.action(api.credits.packs.claim, {});
		await other.t.action(api.credits.packs.claim, {});
		// A redelivery changes nothing.
		await postPack(user, event(user, "evt_1"));

		expect(await bought(user)).toEqual({ credits: 1440 });
		expect(await bought(other)).toEqual({ credits: 240 });
	});

	it("doesn't move when credits are spent or refilled", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		await user.t.action(api.credits.packs.claim, {});
		vi.setSystemTime(Date.UTC(2026, 10, 2, 12));
		expect(await bought(user)).toEqual({ credits: 240 });
	});
});
