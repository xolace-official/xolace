// @vitest-environment edge-runtime
/**
 * Gifting a month of Plus to a free user (#1028), through the functions the
 * app calls and the grant they schedule, with RevenueCat's REST API stubbed.
 * Failure modes: buying it gives the giver Plus or credits; a claim grants
 * twice (retried, or two at once, or RevenueCat's answer lost); a failed
 * grant marks the gift claimed, or leaves it stuck; someone who already has
 * Plus is granted a month that runs alongside it (#1029 saves it instead).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import {
	PLUS_ENTITLEMENT_RC_ID,
	stubRevenueCat,
} from "../credits/packs.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { oneMonthAfter } from "./plusMonth";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
const posthog = vi.hoisted(() => ({
	captured: [] as { event: string; properties?: Record<string, unknown> }[],
}));
vi.mock("../posthog", () => ({
	posthog: {
		capture: (
			_ctx: unknown,
			e: { event: string; properties?: Record<string, unknown> }
		) => {
			posthog.captured.push(e);
			return Promise.resolve();
		},
	},
}));
vi.mock("../rag", async () => (await mocks()).ragMock());
// Who the server's Plus check (the mirrored entitlement) says has Plus.
const plus = vi.hoisted(() => ({ holders: new Set<string>() }));
vi.mock("../revenuecat", () => ({
	revenuecat: {
		hasEntitlement: async (
			_ctx: unknown,
			{ appUserId }: { appUserId: string }
		) => plus.holders.has(appUserId),
		registerRoutes: () => undefined,
	},
}));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const PLUS_MONTH = "xolace_gift_plus_month";
const NOW = Date.UTC(2026, 11, 7, 12);
/** One calendar month after `NOW`: when the gifted month ends. */
const MONTH_LATER = Date.UTC(2027, 0, 7, 12);
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	rc = stubRevenueCat();
	posthog.captured = [];
	plus.holders.clear();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

async function giverAndRecipient() {
	const giver = await asNewUser();
	giver.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	const recipient = await asNewUser(2, giver.root);
	return { giver, recipient };
}

/** The giver buys a gift; resolves to its code. */
async function buyGift(
	giver: SeededUser,
	transactionId = "txn_1",
	productId = PLUS_MONTH
) {
	rc.buy(giver.profileId, { productId, transactionId });
	await giver.t.action(api.gifts.give.recordPurchases, {});
	const [gift] = await giver.t.query(api.gifts.give.given, {});
	if (!gift) {
		throw new Error("the gift should be recorded");
	}
	return gift.code;
}

const purchased = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).purchased;

describe("buying a Plus-month gift (#1028)", () => {
	it("records it for the giver, and gives the giver neither Plus nor credits", async () => {
		const { giver } = await giverAndRecipient();
		await buyGift(giver);

		const given = await giver.t.query(api.gifts.give.given, {});
		expect(given).toEqual([
			expect.objectContaining({ claimed: false, kind: "plus_month" }),
		]);
		expect(given[0]).not.toHaveProperty("credits");
		await giver.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect(rc.grantRequests).toEqual([]);
		expect(await purchased(giver)).toBe(0);
	});
});

const claim = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.claim, { code });
const preview = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.preview, { code });
const plusMonth = (user: SeededUser, code: string) =>
	user.t.query(api.gifts.claim.plusMonth, { code });
const runGrants = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);
const claimedByGiver = async (giver: SeededUser) =>
	(await giver.t.query(api.gifts.give.given, {}))[0]?.claimed;
const plusMonthGift = { gift: { kind: "plus_month" }, ok: true };

describe("claiming a Plus month as a free user (#1028)", () => {
	it("asks RevenueCat for a month of Plus, then reads as claimed", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);

		expect(await claim(recipient, code)).toEqual({
			...plusMonthGift,
			claimed: false,
			starting: true,
		});
		// Not claimed until RevenueCat has granted it.
		expect(await plusMonth(recipient, code)).toBe("starting");
		expect(await claimedByGiver(giver)).toBe(false);

		await runGrants(recipient);

		expect(rc.grants).toEqual([
			{
				customer: recipient.profileId,
				entitlementId: PLUS_ENTITLEMENT_RC_ID,
				expiresAt: MONTH_LATER,
			},
		]);
		expect(await plusMonth(recipient, code)).toBe("started");
		expect(await claimedByGiver(giver)).toBe(true);
		expect(await claim(recipient, code)).toEqual({
			...plusMonthGift,
			claimed: true,
		});
		// No credits: the Plus allotment comes from the entitlement hook.
		expect(await purchased(recipient)).toBe(0);
	});

	it("tells no one else how a claim is going", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const other = await asNewUser(3, giver.root);
		const code = await buyGift(giver);
		await claim(recipient, code);

		expect(await plusMonth(other, code)).toBe("not_started");
		expect(await plusMonth(giver, code)).toBe("not_started");
		expect(await plusMonth(other, "K7QX-29PM")).toBe("not_started");
	});
});

describe("a Plus month is granted once (#1028)", () => {
	it("asks RevenueCat once, however often the claim is retried", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);

		await claim(recipient, code);
		await claim(recipient, code);
		expect(await preview(recipient, code)).toEqual({
			...plusMonthGift,
			claimed: false,
			starting: true,
		});
		await runGrants(recipient);
		await claim(recipient, code);
		await runGrants(recipient);

		expect(rc.grantRequests).toHaveLength(1);
		expect(rc.grants).toHaveLength(1);
	});

	it("holds the gift for whoever claimed it first", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const other = await asNewUser(3, giver.root);
		const code = await buyGift(giver);

		const results = await Promise.all([
			claim(recipient, code),
			claim(other, code),
		]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		const taken = { code: "gift_already_claimed", ok: false };
		// While it's being granted, and after.
		expect(results.filter((r) => !r.ok)).toEqual([taken]);
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		const [loser] = results[0]?.ok ? [other] : [recipient];
		expect(await claim(loser, code)).toEqual(taken);
	});

	it("grants once when RevenueCat applied it but its answer was lost", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		rc.failGrants(1, 503, true);

		await claim(recipient, code);
		await runGrants(recipient);

		// Retried with the same end, which RevenueCat ignores as a duplicate.
		expect(rc.grantRequests).toHaveLength(2);
		expect(new Set(rc.grantRequests.map((g) => g.expiresAt))).toEqual(
			new Set([MONTH_LATER])
		);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, code)).toBe("started");
	});
});

describe("a failed grant (#1028)", () => {
	it("never marks the gift claimed, and is retried until it's granted", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		rc.failGrants(2);

		await claim(recipient, code);
		// Only the first try: its retry waits 30 s.
		vi.advanceTimersByTime(1);
		await recipient.root.finishInProgressScheduledFunctions();
		expect(rc.grantRequests).toHaveLength(1);
		expect(await claimedByGiver(giver)).toBe(false);
		expect(await plusMonth(recipient, code)).toBe("starting");

		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, code)).toBe("started");
		expect(await claimedByGiver(giver)).toBe(true);
	});

	it("stops after the last retry, unclaimed, and the claimer can try again", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const other = await asNewUser(3, giver.root);
		const code = await buyGift(giver);
		rc.failGrants(5);

		await claim(recipient, code);
		await runGrants(recipient);
		expect(rc.grantRequests).toHaveLength(5);
		expect(rc.grants).toEqual([]);
		expect(await plusMonth(recipient, code)).toBe("not_started");
		expect(await claimedByGiver(giver)).toBe(false);
		// Still theirs to claim, not anyone else's.
		expect(await preview(recipient, code)).toEqual({
			...plusMonthGift,
			claimed: false,
		});
		expect(await claim(other, code)).toEqual({
			code: "gift_already_claimed",
			ok: false,
		});

		// Later, RevenueCat is back: the same month, from the first claim.
		vi.setSystemTime(Date.now() + DAY_MS);
		await claim(recipient, code);
		await runGrants(recipient);
		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: MONTH_LATER }),
		]);
		expect(await claimedByGiver(giver)).toBe(true);
	});

	it("a stopped month claimed again waits behind another month that started meanwhile", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		rc.failGrants(5);
		await claim(recipient, first);
		await runGrants(recipient);
		// RevenueCat is back; a second month starts, since the first's run stopped.
		await claim(recipient, second);
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);

		expect(await preview(recipient, first)).toMatchObject({ waiting: true });
		expect(await claim(recipient, first)).toMatchObject({
			claimed: true,
			waiting: true,
		});
		await runGrants(recipient);
		// Never two months at once.
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, first)).toBe("waiting");
	});

	it("grants once when every answer was lost, and the claim again isn't refused as Plus", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		rc.failGrants(5, 503, true);

		await claim(recipient, code);
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, code)).toBe("not_started");
		// RevenueCat's webhook has landed: the server sees the granted Plus.
		plus.holders.add(recipient.profileId);

		expect(await claim(recipient, code)).toMatchObject({ ok: true });
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await claimedByGiver(giver)).toBe(true);
	});

	it("starts again on the next claim when a try never answered", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);

		await claim(recipient, code);
		// The grant's action died: nothing ran, nothing was rescheduled.
		await recipient.root.run(async (ctx) => {
			for (const job of await ctx.db.system
				.query("_scheduled_functions")
				.collect()) {
				await ctx.scheduler.cancel(job._id);
			}
		});
		await claim(recipient, code);
		await runGrants(recipient);
		expect(rc.grantRequests).toEqual([]);

		vi.setSystemTime(Date.now() + HOUR_MS);
		await claim(recipient, code);
		await runGrants(recipient);
		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: MONTH_LATER }),
		]);
		expect(await claimedByGiver(giver)).toBe(true);
	});
});

const waiting = (user: SeededUser) =>
	user.t.query(api.gifts.plusMonth.waiting, {});

describe("claiming a Plus month while subscribed (#1029)", () => {
	it("saves the month to wait, grants nothing yet, and reads as claimed", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const other = await asNewUser(3, giver.root);
		const code = await buyGift(giver);
		plus.holders.add(recipient.profileId);

		expect(await preview(recipient, code)).toEqual({
			...plusMonthGift,
			claimed: false,
			waiting: true,
		});
		expect(await claim(recipient, code)).toEqual({
			...plusMonthGift,
			claimed: true,
			waiting: true,
		});
		await runGrants(recipient);

		expect(rc.grantRequests).toEqual([]);
		expect(await plusMonth(recipient, code)).toBe("waiting");
		expect(await waiting(recipient)).toEqual([{ claimedAt: NOW }]);
		expect(await claimedByGiver(giver)).toBe(true);
		// Theirs now: a retry answers the same, and no one else can take it.
		expect(await claim(recipient, code)).toEqual({
			...plusMonthGift,
			claimed: true,
			waiting: true,
		});
		expect(await claim(other, code)).toEqual({
			code: "gift_already_claimed",
			ok: false,
		});
		expect(await waiting(other)).toEqual([]);
	});

	it("still gets credit gifts", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1", "xolace_gift_credits_240");
		plus.holders.add(recipient.profileId);

		expect(await claim(recipient, code)).toMatchObject({
			claimed: true,
			ok: true,
		});
		expect(await purchased(recipient)).toBe(240);
		expect(await waiting(recipient)).toEqual([]);
	});
});

/** RevenueCat says `user`'s Plus ended: the server stops seeing it, then the hook runs. */
async function plusEnds(user: SeededUser) {
	plus.holders.delete(user.profileId);
	await user.root.mutation(internal.premium.onEntitlementDeactivated, {
		appUserId: user.profileId,
		entitlementId: "xolace-plus",
		isSandbox: false,
		sourceEventType: "EXPIRATION",
	});
}

/** RevenueCat says `user` has Plus: the server sees it from now on. */
function plusStarts(user: SeededUser) {
	plus.holders.add(user.profileId);
}

describe("a waiting month starts when Plus ends (#1029)", () => {
	it("is granted a month from when Plus ended, not from the claim", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		plusStarts(recipient);
		await claim(recipient, code);

		const ENDED = NOW + 10 * DAY_MS;
		vi.setSystemTime(ENDED);
		await plusEnds(recipient);
		expect(await plusMonth(recipient, code)).toBe("starting");
		await runGrants(recipient);

		expect(rc.grants).toEqual([
			{
				customer: recipient.profileId,
				entitlementId: PLUS_ENTITLEMENT_RC_ID,
				expiresAt: Date.UTC(2027, 0, 17, 12),
			},
		]);
		expect(await plusMonth(recipient, code)).toBe("started");
		expect(await waiting(recipient)).toEqual([]);
		expect(await claimedByGiver(giver)).toBe(true);
	});

	it("queues two months in claim order, each starting after the one before ends", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		plusStarts(recipient);
		await claim(recipient, second);
		vi.setSystemTime(NOW + HOUR_MS);
		await claim(recipient, first);
		expect(await waiting(recipient)).toEqual([
			{ claimedAt: NOW },
			{ claimedAt: NOW + HOUR_MS },
		]);

		vi.setSystemTime(NOW + DAY_MS);
		await plusEnds(recipient);
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, second)).toBe("started");
		expect(await plusMonth(recipient, first)).toBe("waiting");
		expect(await waiting(recipient)).toEqual([{ claimedAt: NOW + HOUR_MS }]);

		// RevenueCat's webhook: the gifted month is Plus; later it ends too.
		plusStarts(recipient);
		const SECOND_ENDS = oneMonthAfter(NOW + DAY_MS);
		vi.setSystemTime(SECOND_ENDS + HOUR_MS);
		await plusEnds(recipient);
		await runGrants(recipient);

		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: SECOND_ENDS }),
			expect.objectContaining({
				expiresAt: oneMonthAfter(SECOND_ENDS + HOUR_MS),
			}),
		]);
		expect(await plusMonth(recipient, first)).toBe("started");
		expect(await waiting(recipient)).toEqual([]);
	});

	it("starts the oldest when a free user claims behind months that never started", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		plusStarts(recipient);
		await claim(recipient, first);
		// Plus ended, but its webhook never reached the hook.
		plus.holders.delete(recipient.profileId);

		expect(await claim(recipient, second)).toMatchObject({
			claimed: true,
			waiting: true,
		});
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, first)).toBe("started");
		expect(await plusMonth(recipient, second)).toBe("waiting");
	});

	it("a free user's claim waits behind months already waiting", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		// Being granted counts as running: the next one waits.
		expect(await claim(recipient, second)).toMatchObject({
			claimed: true,
			waiting: true,
		});
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, second)).toBe("waiting");
	});
});

describe("the deactivated hook starts one month at a time (#1029)", () => {
	async function twoWaiting() {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		plusStarts(recipient);
		await claim(recipient, first);
		await claim(recipient, second);
		return { first, giver, recipient, second };
	}

	it("starts one, however often or at once the webhook lands", async () => {
		const { first, recipient, second } = await twoWaiting();
		plus.holders.delete(recipient.profileId);

		await Promise.all([plusEnds(recipient), plusEnds(recipient)]);
		await plusEnds(recipient);
		await runGrants(recipient);
		// Its own webhook hasn't landed yet: a late redelivery starts nothing.
		await plusEnds(recipient);
		await runGrants(recipient);

		expect(rc.grantRequests).toHaveLength(1);
		expect(await plusMonth(recipient, first)).toBe("started");
		expect(await plusMonth(recipient, second)).toBe("waiting");
	});

	it("starts nothing while the server still sees Plus", async () => {
		const { first, recipient } = await twoWaiting();
		await recipient.root.mutation(internal.premium.onEntitlementDeactivated, {
			appUserId: recipient.profileId,
			entitlementId: "xolace-plus",
			isSandbox: false,
			sourceEventType: "EXPIRATION",
		});
		await runGrants(recipient);

		expect(rc.grantRequests).toEqual([]);
		expect(await plusMonth(recipient, first)).toBe("waiting");
	});

	it("retries a failed grant until RevenueCat grants it", async () => {
		const { first, giver, recipient } = await twoWaiting();
		rc.failGrants(3);

		await plusEnds(recipient);
		await runGrants(recipient);

		expect(rc.grantRequests).toHaveLength(4);
		expect(new Set(rc.grantRequests.map((g) => g.expiresAt))).toEqual(
			new Set([MONTH_LATER])
		);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, first)).toBe("started");
		expect(await claimedByGiver(giver)).toBe(true);
	});

	it("waits again, first in line, when every try failed, and the sweep starts it", async () => {
		const { first, recipient, second } = await twoWaiting();
		rc.failGrants(5);

		await plusEnds(recipient);
		await runGrants(recipient);
		expect(rc.grants).toEqual([]);
		expect(await plusMonth(recipient, first)).toBe("waiting");
		expect(await waiting(recipient)).toHaveLength(2);

		// RevenueCat is back: the hourly sweep starts it, with the end it kept.
		vi.setSystemTime(Date.now() + HOUR_MS);
		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: MONTH_LATER }),
		]);
		expect(await plusMonth(recipient, first)).toBe("started");
		expect(await plusMonth(recipient, second)).toBe("waiting");
	});

	it("never grants a queued month twice when RevenueCat applied it but every answer was lost", async () => {
		const { first, recipient, second } = await twoWaiting();
		rc.failGrants(5, 503, true);

		await plusEnds(recipient);
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, first)).toBe("waiting");

		// Its webhook lands: the month RevenueCat applied is Plus, then runs out.
		plusStarts(recipient);
		await sweep(recipient);
		await runGrants(recipient);
		plus.holders.delete(recipient.profileId);
		vi.setSystemTime(MONTH_LATER + HOUR_MS);
		await sweep(recipient);
		await runGrants(recipient);

		// The next month starts; the first isn't granted afresh.
		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: MONTH_LATER }),
			expect.objectContaining({
				expiresAt: oneMonthAfter(MONTH_LATER + HOUR_MS),
			}),
		]);
		expect(await plusMonth(recipient, second)).toBe("started");
		expect(await waiting(recipient)).toEqual([]);
	});

	it("the sweep starts again a queued try that never answered, with the same end", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		plusStarts(recipient);
		await claim(recipient, code);
		await plusEnds(recipient);
		// The grant's action died: nothing ran, nothing was rescheduled.
		await recipient.root.run(async (ctx) => {
			for (const job of await ctx.db.system
				.query("_scheduled_functions")
				.collect()) {
				await ctx.scheduler.cancel(job._id);
			}
		});
		// Not overdue yet. Only what's due now runs: the cancelled jobs'
		// timers would move the clock on.
		await sweep(recipient);
		vi.advanceTimersByTime(1);
		await recipient.root.finishInProgressScheduledFunctions();
		expect(rc.grantRequests).toEqual([]);
		expect(await plusMonth(recipient, code)).toBe("starting");

		vi.setSystemTime(Date.now() + HOUR_MS);
		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: MONTH_LATER }),
		]);
		expect(await plusMonth(recipient, code)).toBe("started");
	});
});

/** Cancels every scheduled job: the grant's action died, nothing retries. */
const killScheduled = (user: SeededUser) =>
	user.root.run(async (ctx) => {
		for (const job of await ctx.db.system
			.query("_scheduled_functions")
			.collect()) {
			await ctx.scheduler.cancel(job._id);
		}
	});

describe("a queued try that died while the server sees Plus (#1029)", () => {
	it("RevenueCat applied it: it waits again, and is never granted a second time", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		plusStarts(recipient);
		await claim(recipient, code);
		// RevenueCat applies the first try but its answer is lost; the
		// retry it scheduled dies.
		rc.failGrants(1, 503, true);
		await plusEnds(recipient);
		vi.advanceTimersByTime(1);
		await recipient.root.finishInProgressScheduledFunctions();
		await killScheduled(recipient);
		expect(rc.grants).toHaveLength(1);
		// RevenueCat's webhook for the applied grant: the server sees Plus.
		plusStarts(recipient);

		vi.setSystemTime(Date.now() + HOUR_MS);
		await sweep(recipient);
		await runGrants(recipient);
		expect(await plusMonth(recipient, code)).toBe("waiting");

		// The gifted Plus runs out: its end has passed, so nothing more.
		vi.setSystemTime(MONTH_LATER + HOUR_MS);
		await plusEnds(recipient);
		await runGrants(recipient);
		expect(rc.grantRequests).toHaveLength(1);
		expect(rc.grants).toHaveLength(1);
	});

	it("a subscription since: it waits, then runs with its first end once that ends", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		plusStarts(recipient);
		await claim(recipient, code);
		await plusEnds(recipient);
		await killScheduled(recipient);
		// They subscribe; the gifted month was never asked for.
		plusStarts(recipient);

		vi.setSystemTime(Date.now() + HOUR_MS);
		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grantRequests).toEqual([]);
		expect(await plusMonth(recipient, code)).toBe("waiting");

		vi.setSystemTime(NOW + 10 * DAY_MS);
		await plusEnds(recipient);
		await runGrants(recipient);
		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: MONTH_LATER }),
		]);
		expect(await plusMonth(recipient, code)).toBe("started");
	});
});

/** The hourly sweep (crons.ts), as the cron runs it. */
const sweep = (user: SeededUser) =>
	user.root.mutation(internal.gifts.plusMonth.sweepWaiting, {});

describe("a queued month whose kept end passed under Plus (#1029)", () => {
	/** Every try fails, the month waits keeping its end, and they resubscribe past it. */
	async function failedThenSubscribedPastItsEnd() {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		plusStarts(recipient);
		await claim(recipient, first);
		await claim(recipient, second);
		rc.failGrants(5);
		await plusEnds(recipient);
		await runGrants(recipient);
		expect(rc.grants).toEqual([]);
		plusStarts(recipient);
		const ENDED = MONTH_LATER + 30 * DAY_MS;
		vi.setSystemTime(ENDED);
		return { ENDED, first, recipient, second };
	}

	it("never ran: it starts with a fresh end, ahead of the months behind it", async () => {
		const { ENDED, first, recipient, second } =
			await failedThenSubscribedPastItsEnd();

		await plusEnds(recipient);
		await runGrants(recipient);

		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: oneMonthAfter(ENDED) }),
		]);
		expect(await plusMonth(recipient, first)).toBe("started");
		expect(await plusMonth(recipient, second)).toBe("waiting");
	});

	it("waits, starting nothing, until RevenueCat can say whether it ran", async () => {
		const { first, recipient, second } = await failedThenSubscribedPastItsEnd();
		rc.down(503);

		await plusEnds(recipient);
		await runGrants(recipient);
		expect(rc.grantRequests).toHaveLength(5);
		expect(await plusMonth(recipient, first)).toBe("waiting");
		expect(await waiting(recipient)).toHaveLength(2);

		rc.down(0);
		vi.setSystemTime(Date.now() + HOUR_MS);
		const at = Date.now();
		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: oneMonthAfter(at) }),
		]);
		expect(await plusMonth(recipient, first)).toBe("started");
		expect(await plusMonth(recipient, second)).toBe("waiting");
	});
});

describe("Plus running out with no webhook (#1029)", () => {
	// RevenueCat's EXPIRATION arrives after the end, when the component
	// already counts Plus inactive, so the deactivated hook doesn't fire.
	it("the sweep starts the next month once Plus has run out", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		plusStarts(recipient);
		await claim(recipient, first);
		await claim(recipient, second);

		// Still Plus: the sweep starts nothing.
		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grantRequests).toEqual([]);

		plus.holders.delete(recipient.profileId);
		const started = Date.now();
		await sweep(recipient);
		await runGrants(recipient);
		expect(await plusMonth(recipient, first)).toBe("started");
		// The gifted month runs: nothing more starts until it ends.
		plusStarts(recipient);
		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, second)).toBe("waiting");

		// It ran out; RevenueCat says nothing.
		plus.holders.delete(recipient.profileId);
		// Within minutes of its end counts as ended.
		vi.setSystemTime(oneMonthAfter(started) - 5 * 60 * 1000);
		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(2);
		expect(await plusMonth(recipient, second)).toBe("started");
	});

	it("a granted month the webhook hasn't reported yet still counts as running", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		plusStarts(recipient);
		await claim(recipient, first);
		await claim(recipient, second);
		await plusEnds(recipient);
		await runGrants(recipient);

		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grants).toHaveLength(1);
		expect(await plusMonth(recipient, second)).toBe("waiting");
	});
});

describe("one month (#1028)", () => {
	it("ends on the same day next month, or that month's last day", () => {
		expect(oneMonthAfter(NOW)).toBe(MONTH_LATER);
		expect(oneMonthAfter(Date.UTC(2027, 0, 31, 9))).toBe(
			Date.UTC(2027, 1, 28, 9)
		);
		expect(oneMonthAfter(Date.UTC(2028, 0, 31))).toBe(Date.UTC(2028, 1, 29));
	});
});

describe("a free user's try that died (#1028)", () => {
	it("the sweep starts it again with the same end, without another claim", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await claim(recipient, code);
		await killScheduled(recipient);

		vi.setSystemTime(Date.now() + HOUR_MS);
		await sweep(recipient);
		await runGrants(recipient);
		expect(rc.grants).toEqual([
			expect.objectContaining({ expiresAt: MONTH_LATER }),
		]);
		expect(await plusMonth(recipient, code)).toBe("started");
		expect(await claimedByGiver(giver)).toBe(true);
	});

	it("the sweep stops it once its end has passed, so the queue moves on", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const held = await buyGift(giver, "txn_1");
		const queued = await buyGift(giver, "txn_2");
		await claim(recipient, held);
		await killScheduled(recipient);
		// Claimed behind the held month: it waits.
		expect(await claim(recipient, queued)).toMatchObject({ waiting: true });

		vi.setSystemTime(MONTH_LATER + HOUR_MS);
		await sweep(recipient);
		await runGrants(recipient);
		expect(await plusMonth(recipient, held)).toBe("not_started");
		expect(rc.grants).toEqual([
			expect.objectContaining({
				expiresAt: oneMonthAfter(MONTH_LATER + HOUR_MS),
			}),
		]);
		expect(await plusMonth(recipient, queued)).toBe("started");
	});

	it("the sheet offers the claim again once the try is overdue", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await claim(recipient, code);
		await killScheduled(recipient);
		expect(await preview(recipient, code)).toMatchObject({ starting: true });

		vi.setSystemTime(Date.now() + HOUR_MS);
		const again = await preview(recipient, code);
		expect(again).toMatchObject({ claimed: false, ok: true });
		expect(again).not.toHaveProperty("starting");
	});
});
