// @vitest-environment edge-runtime
import { makeFunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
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

const PROBE = "credits/oneTimePurchases.probes";
const THING = "xolace_probe_thing";

const webhook = makeFunctionReference<"action", { body: unknown }, string>(
	`${PROBE}:webhook`
);
const claim = makeFunctionReference<
	"action",
	{ profileId: Id<"emotional_profiles"> },
	(string | null)[]
>(`${PROBE}:claim`);
const recordedFor = makeFunctionReference<
	"query",
	{ transactionId: string },
	string | null
>(`${PROBE}:recordedFor`);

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

const event = (user: SeededUser, id: string, transactionId = "txn_1") =>
	packEvent({ appUserId: user.profileId, id, productId: THING, transactionId });

const purchased = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).purchased;

describe("a second product family through the webhook (#1023)", () => {
	it("verifies its purchase and records it with its own step, once", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: THING, transactionId: "txn_1" });
		const body = event(user, "evt_1");

		expect(await user.root.action(webhook, { body })).toBe("done");
		expect(await user.root.query(recordedFor, { transactionId: "txn_1" })).toBe(
			user.profileId
		);

		expect(await user.root.action(webhook, { body })).toBe("done");
		expect(
			await user.root.action(webhook, { body: event(user, "evt_2") })
		).toBe("done");
		expect(
			await user.root.action(claim, { profileId: user.profileId })
		).toEqual([null]);
	});

	it("asks for a retry until RevenueCat lists the transaction for that customer", async () => {
		const user = await asNewUser();
		const body = event(user, "evt_1");
		expect(await user.root.action(webhook, { body })).toBe("retry");
		expect(
			await user.root.query(recordedFor, { transactionId: "txn_1" })
		).toBeNull();

		rc.buy(user.profileId, { productId: THING, transactionId: "txn_1" });
		expect(await user.root.action(webhook, { body })).toBe("done");
		expect(await user.root.query(recordedFor, { transactionId: "txn_1" })).toBe(
			user.profileId
		);
	});

	it("takes an App Store sandbox purchase with no flag set", async () => {
		vi.stubEnv("REVENUECAT_ALLOW_TEST_STORE", "false");
		const user = await asNewUser();
		rc.buy(user.profileId, {
			environment: "sandbox",
			productId: THING,
			transactionId: "txn_1",
		});
		const body = packEvent({
			appUserId: user.profileId,
			environment: "SANDBOX",
			id: "evt_1",
			productId: THING,
			transactionId: "txn_1",
		});
		expect(await user.root.action(webhook, { body })).toBe("done");
		expect(await user.root.query(recordedFor, { transactionId: "txn_1" })).toBe(
			user.profileId
		);
	});

	it("drops a Test Store purchase unless the flag allows it", async () => {
		vi.stubEnv("REVENUECAT_ALLOW_TEST_STORE", "false");
		const user = await asNewUser();
		rc.buy(user.profileId, {
			environment: "sandbox",
			productId: THING,
			store: "test_store",
			transactionId: "txn_1",
		});
		const body = packEvent({
			appUserId: user.profileId,
			environment: "SANDBOX",
			id: "evt_1",
			productId: THING,
			store: "TEST_STORE",
			transactionId: "txn_1",
		});
		expect(await user.root.action(webhook, { body })).toBe("done");
		expect(
			await user.root.query(recordedFor, { transactionId: "txn_1" })
		).toBeNull();

		vi.stubEnv("REVENUECAT_ALLOW_TEST_STORE", "true");
		expect(
			await user.root.action(webhook, {
				body: { ...body, event: { ...body.event, id: "evt_2" } },
			})
		).toBe("done");
		expect(await user.root.query(recordedFor, { transactionId: "txn_1" })).toBe(
			user.profileId
		);
	});

	it("ignores a credit pack: that's the pack family's", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, {
			productId: "xolace_credits_240",
			transactionId: "txn_1",
		});
		const body = packEvent({
			appUserId: user.profileId,
			id: "evt_1",
			productId: "xolace_credits_240",
			transactionId: "txn_1",
		});
		expect(await user.root.action(webhook, { body })).toBe("done");
		expect(
			await user.root.query(recordedFor, { transactionId: "txn_1" })
		).toBeNull();
		expect(await purchased(user)).toBe(0);
	});
});

describe("a second product family through the claim (#1023)", () => {
	it("records the caller's verified purchases, and the webhook after it records nothing more", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: THING, transactionId: "txn_1" });
		rc.buy(user.profileId, {
			productId: "xolace_credits_240",
			transactionId: "txn_2",
		});

		expect(
			await user.root.action(claim, { profileId: user.profileId })
		).toEqual(["thing"]);
		expect(
			await user.root.action(webhook, { body: event(user, "evt_1") })
		).toBe("done");
		expect(
			await user.root.action(claim, { profileId: user.profileId })
		).toEqual([null]);
		expect(await purchased(user)).toBe(0);
	});
});

describe("the pack family beside it (#1023)", () => {
	it("never grants the second family's product as pack credits", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: THING, transactionId: "txn_1" });

		expect((await postPack(user, event(user, "evt_1"))).status).toBe(200);
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 0,
		});
		expect(await purchased(user)).toBe(0);
		expect(
			await user.root.query(recordedFor, { transactionId: "txn_1" })
		).toBeNull();
	});
});
