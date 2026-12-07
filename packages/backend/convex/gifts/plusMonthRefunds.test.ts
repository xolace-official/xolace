// @vitest-environment edge-runtime
/**
 * Store refunds of Plus-month gifts (#1031), through RevenueCat's pack
 * webhook (a CANCELLATION of the gift's transaction), with RevenueCat's
 * REST API stubbed. Failure modes: a refunded month can still be claimed,
 * keeps running, or keeps its place in the queue; a grant in flight lands
 * after the refund and stays; the next month starts while the refunded one's
 * revoke is pending, and that revoke ends it too; a month that never ran or
 * already ended is revoked anyway (ending another grant); a redelivery
 * revokes twice; the refund escapes the giver's repeated-refund flag; a
 * refund before the purchase is recorded lets it be recorded later.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import {
	PLUS_ENTITLEMENT_RC_ID,
	postPack,
	refundEvent,
	stubRevenueCat,
} from "../credits/packs.helpers";
import { revokePromotionalEntitlement } from "../credits/storePurchases";
import { PLUS_ENTITLEMENT_ID } from "../lib/premium";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { OVERDUE_MS, oneMonthAfter } from "./plusMonth";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
const posthog = vi.hoisted(() => ({
	captured: [] as { event: string; properties?: Record<string, unknown> }[],
}));
vi.mock("../posthog", () => ({
	posthog: {
		capture: async (
			_ctx: unknown,
			e: { event: string; properties?: Record<string, unknown> }
		) => {
			posthog.captured.push(e);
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
		registerRoutes: () => {},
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
const CREDIT_GIFT = "xolace_gift_credits_240";
const NOW = Date.UTC(2026, 11, 7, 12);
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60 * 1000;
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
	vi.restoreAllMocks();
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

/** The giver buys a gift as `transactionId`; resolves to its code. */
async function buyGift(
	giver: SeededUser,
	transactionId: string,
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

/** The store refunds the giver's `transactionId`, as RevenueCat tells the pack webhook. */
async function refund(
	giver: SeededUser,
	id: string,
	transactionId: string,
	productId = PLUS_MONTH
) {
	const res = await postPack(
		giver,
		refundEvent({ appUserId: giver.profileId, id, productId, transactionId })
	);
	expect(res.status).toBe(200);
}

const claim = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.claim, { code });
const preview = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.preview, { code });
const plusMonth = (user: SeededUser, code: string) =>
	user.t.query(api.gifts.claim.plusMonth, { code });
const waiting = (user: SeededUser) =>
	user.t.query(api.gifts.plusMonth.waiting, {});
const lookup = (user: SeededUser, code: string) =>
	user.root.mutation(internal.gifts.lookup.byCode, {
		code,
		visitor: "visitor",
	});
/** Runs every scheduled grant, revoke and retry, however far ahead. */
const runAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);
/** The hourly sweep (crons.ts), as the cron runs it. */
const sweep = (user: SeededUser) =>
	user.root.mutation(internal.gifts.plusMonth.sweepWaiting, {});
/** The gifts `user` claimed, as stored. */
const giftsOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("gifts")
			.withIndex("by_claimer_and_plusGrant", (q) =>
				q.eq("claimerProfileId", user.profileId)
			)
			.collect()
	);
const refundRows = (user: SeededUser) =>
	user.root.run((ctx) => ctx.db.query("credit_pack_refunds").collect());
const flaggedAt = async (user: SeededUser) =>
	(
		await user.root.run((ctx) =>
			ctx.db.get("emotional_profiles", user.profileId)
		)
	)?.creditPackRefundsFlaggedAt;
const revokeOf = (user: SeededUser) => ({
	customer: user.profileId,
	entitlementId: PLUS_ENTITLEMENT_RC_ID,
});
const CANCELLED = { code: "gift_cancelled", ok: false };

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

describe("a Plus month refunded before it's claimed (#1031)", () => {
	it("can't be claimed or previewed, grants nothing, and is logged once", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");

		await refund(giver, "evt_r1", "txn_1");
		await refund(giver, "evt_r1", "txn_1");
		expect(await preview(recipient, code)).toEqual(CANCELLED);
		expect(await claim(recipient, code)).toEqual(CANCELLED);
		expect(await lookup(giver, code)).toEqual({
			gift: { claimable: false, kind: "plus_month" },
			ok: true,
		});
		await runAll(recipient);
		expect(rc.grantRequests).toEqual([]);
		expect(rc.revokes).toEqual([]);
		expect(await refundRows(giver)).toEqual([
			expect.objectContaining({ requested: 0, takenBack: 0 }),
		]);
	});

	it("is never recorded when the refund came before the purchase was", async () => {
		const { giver } = await giverAndRecipient();
		rc.buy(giver.profileId, { productId: PLUS_MONTH, transactionId: "txn_1" });
		await refund(giver, "evt_r1", "txn_1");

		expect(await giver.t.action(api.gifts.give.recordPurchases, {})).toEqual({
			recorded: 0,
		});
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([]);
	});
});

describe("a running Plus month refunded (#1031)", () => {
	it("has its promotional grant revoked, so Plus ends early", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		await runAll(recipient);
		expect(rc.grants).toHaveLength(1);

		vi.setSystemTime(NOW + 5 * DAY_MS);
		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(rc.grants).toEqual([]);
		// What an old build reads: the month it claimed, now over.
		expect(await plusMonth(recipient, code)).toBe("started");
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			expect.objectContaining({ claimed: true, code }),
		]);
	});

	it("starts the next waiting month once the grant is revoked, not before", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		const claimedAt = Date.now();
		await claim(recipient, second); // a gifted month runs: it waits
		expect(await waiting(recipient)).toEqual([{ claimedAt }]);

		const REFUNDED = NOW + 10 * DAY_MS;
		vi.setSystemTime(REFUNDED);
		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		// Had it started first, the revoke would have ended it too.
		expect(rc.grants).toEqual([
			{ ...revokeOf(recipient), expiresAt: oneMonthAfter(REFUNDED) },
		]);
		expect(await plusMonth(recipient, second)).toBe("started");
		expect(await waiting(recipient)).toEqual([]);
	});

	it("starts nothing while they subscribe", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		plus.holders.add(recipient.profileId); // a subscription since

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(rc.grants).toEqual([]);
		expect(await plusMonth(recipient, second)).toBe("waiting");
	});

	it("is revoked once, however often the refund is delivered", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		await runAll(recipient);

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);
		await refund(giver, "evt_r1", "txn_1");
		await refund(giver, "evt_r2", "txn_1");
		await runAll(recipient);

		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(await refundRows(giver)).toHaveLength(1);
	});
});

describe("a refunded month's revoke that fails (#1031)", () => {
	it("is retried until RevenueCat revokes it", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		await runAll(recipient);
		rc.failRevokes(2);

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		expect(rc.revokes).toHaveLength(3);
		expect(rc.grants).toEqual([]);
	});

	it("is logged after the last try, and holds the queue until the month's own end", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		rc.failRevokes(5);

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);
		expect(rc.revokes).toHaveLength(5);
		expect(error).toHaveBeenCalledWith(
			expect.stringContaining("never revoked"),
			expect.anything()
		);
		// Its grant may still run: nothing starts alongside it.
		await sweep(recipient);
		await runAll(recipient);
		expect(await plusMonth(recipient, second)).toBe("waiting");

		vi.setSystemTime(oneMonthAfter(NOW) + HOUR_MS);
		await sweep(recipient);
		await runAll(recipient);
		expect(await plusMonth(recipient, second)).toBe("started");
	});
});

describe("a Plus month refunded while it's being granted (#1031)", () => {
	it("never grants a try that hadn't started", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		expect(rc.grantRequests).toEqual([]);
		expect(rc.grants).toEqual([]);
		expect(await claim(recipient, code)).toEqual(CANCELLED);
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			expect.objectContaining({ claimed: false, code }),
		]);
	});

	it("revokes a grant in flight that lands after the refund, and never reads as claimed", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		let whileRevoking: unknown;
		rc.onNextGrant(async () => {
			await refund(giver, "evt_r1", "txn_1");
			whileRevoking = await plusMonth(recipient, code);
		});

		await runAll(recipient);

		// It never ran as theirs, before the revoke or after.
		expect(whileRevoking).toBe("not_started");
		expect(await plusMonth(recipient, code)).toBe("not_started");
		expect(rc.grantRequests).toHaveLength(1);
		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(rc.grants).toEqual([]);
		expect(await claim(recipient, code)).toEqual(CANCELLED);
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			expect.objectContaining({ claimed: false, code }),
		]);
		expect(posthog.captured).not.toContainEqual(
			expect.objectContaining({ event: "gift_claimed" })
		);
	});

	it("reads as cancelled to its claimer when it had waited in the queue", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second); // claimed, and waits behind the first
		let whileRevoking: unknown;
		rc.onNextGrant(async () => {
			await refund(giver, "evt_r2", "txn_2");
			whileRevoking = await plusMonth(recipient, second);
		});

		// The first month ends and the sweep starts the second from the queue.
		vi.setSystemTime(oneMonthAfter(NOW) + HOUR_MS);
		await sweep(recipient);
		await runAll(recipient);

		// It had an end from the queue, but RevenueCat never confirmed it ran.
		expect(whileRevoking).toBe("not_started");
		expect(await plusMonth(recipient, second)).toBe("not_started");
		expect(await preview(recipient, second)).toEqual(CANCELLED);
		expect(await claim(recipient, second)).toEqual(CANCELLED);
		expect(rc.revokes).toEqual([revokeOf(recipient)]);
	});

	it("revokes a grant applied whose answer was lost, and stops retrying", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		rc.failGrants(1, 503, true);
		vi.advanceTimersByTime(1); // the first try only; its retry is 30 s out
		await recipient.root.finishInProgressScheduledFunctions();
		expect(rc.grants).toHaveLength(1); // applied, though it said 503

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		expect(rc.grantRequests).toHaveLength(1);
		expect(rc.grants).toEqual([]);
	});
});

describe("a grant try the scheduler ran late (#1031)", () => {
	it("is waited for by a refund from when it began, not when it was due", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		const BEGAN = NOW + 20 * MINUTE_MS;
		let revokeAt: number | undefined;
		rc.onNextGrant(async () => {
			await refund(giver, "evt_r1", "txn_1");
			const [gift] = await giftsOf(recipient);
			const grant = gift?.plusGrant;
			revokeAt = grant && "nextTryAt" in grant ? grant.nextTryAt : undefined;
		});
		vi.setSystemTime(BEGAN); // the try due at NOW begins 20 minutes late
		vi.advanceTimersByTime(1);
		await recipient.root.finishInProgressScheduledFunctions();

		expect(revokeAt).toBe(BEGAN + 1 + OVERDUE_MS);
		await runAll(recipient);
		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(rc.grants).toEqual([]);
	});
});

describe("a refunded month's revoke whose action died (#1031)", () => {
	it("is tried again by the sweep once long overdue, then the queue moves on", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);

		await refund(giver, "evt_r1", "txn_1");
		const REFUNDED = Date.now();
		// The revoke's action dies: nothing answers and nothing retries it.
		await recipient.root.run(async (ctx) => {
			for (const job of await ctx.db.system
				.query("_scheduled_functions")
				.collect()) {
				if (job.state.kind === "pending") {
					await ctx.scheduler.cancel(job._id);
				}
			}
		});

		vi.setSystemTime(REFUNDED + 5 * MINUTE_MS);
		await sweep(recipient);
		await runAll(recipient);
		expect(rc.revokes).toEqual([]);
		expect(await plusMonth(recipient, second)).toBe("waiting");

		vi.setSystemTime(REFUNDED + OVERDUE_MS + MINUTE_MS);
		await sweep(recipient);
		await runAll(recipient);
		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(await plusMonth(recipient, second)).toBe("started");
	});
});

describe("a refunded month's revoke tried again (#1031)", () => {
	/** Cancels every job not yet run: as if each action died before it answered. */
	const jobsDie = (user: SeededUser) =>
		user.root.run(async (ctx) => {
			for (const job of await ctx.db.system
				.query("_scheduled_functions")
				.collect()) {
				if (job.state.kind === "pending") {
					await ctx.scheduler.cancel(job._id);
				}
			}
		});
	const pendingRevokes = (user: SeededUser) =>
		user.root.run(
			async (ctx) =>
				(await ctx.db.system.query("_scheduled_functions").collect()).filter(
					(job) =>
						job.name === "gifts/refunds:revoke" && job.state.kind === "pending"
				).length
		);
	const giftIdOf = async (user: SeededUser, code: string) => {
		const gift = (await giftsOf(user)).find((g) => g.code === code);
		if (!gift) {
			throw new Error("the gift should be claimed");
		}
		return gift._id;
	};

	it("runs one try at a time: a try that starts after its retry never reaches RevenueCat", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		const giftId = await giftIdOf(recipient, first);

		await refund(giver, "evt_r1", "txn_1"); // try 0, which the scheduler holds up
		vi.setSystemTime(Date.now() + OVERDUE_MS + MINUTE_MS);
		await sweep(recipient); // try 1
		let staleRan = false;
		rc.onNextRevoke(async () => {
			// Try 0 starts at last, with try 1 on its way to RevenueCat.
			await recipient.root.action(internal.gifts.refunds.revoke, {
				attempt: 0,
				giftId,
			});
			staleRan = true;
		});
		await runAll(recipient);

		expect(staleRan).toBe(true);
		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(await plusMonth(recipient, second)).toBe("started");
		expect(rc.grants).toHaveLength(1); // the second month's, which no revoke ended
	});

	it("isn't tried again while a try that began late is still on its way", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);

		await refund(giver, "evt_r1", "txn_1");
		// The scheduler runs the try late; the sweep looks while it waits on RevenueCat.
		vi.setSystemTime(Date.now() + OVERDUE_MS + MINUTE_MS);
		let retried = -1;
		rc.onNextRevoke(async () => {
			vi.setSystemTime(Date.now() + 5 * MINUTE_MS);
			await sweep(recipient);
			retried = await pendingRevokes(recipient);
		});
		vi.advanceTimersByTime(1);
		await recipient.root.finishInProgressScheduledFunctions();
		await runAll(recipient);

		expect(retried).toBe(0);
		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(await plusMonth(recipient, second)).toBe("started");
	});

	it("recovers the last try too, when it went quiet", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		const giftId = await giftIdOf(recipient, first);

		await refund(giver, "evt_r1", "txn_1");
		const REFUNDED = Date.now();
		await jobsDie(recipient);
		// Four tries failed; the last one began, then its action died.
		await recipient.root.run(async (ctx) => {
			const gift = await ctx.db.get("gifts", giftId);
			const grant = gift?.plusGrant;
			if (grant?.state !== "revoking") {
				throw new Error("the month should be being revoked");
			}
			await ctx.db.patch("gifts", giftId, {
				plusGrant: { ...grant, attempts: 4, nextTryAt: REFUNDED },
			});
		});
		vi.setSystemTime(REFUNDED + OVERDUE_MS + MINUTE_MS);
		await sweep(recipient);
		await runAll(recipient);

		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(await plusMonth(recipient, second)).toBe("started");
	});

	it("keeps recovering a revoke whose retry went quiet too", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		const giftId = await giftIdOf(recipient, first);

		await refund(giver, "evt_r1", "txn_1");
		const REFUNDED = Date.now();
		await jobsDie(recipient);
		// The last try died, then so does the sweep's retry of it.
		await recipient.root.run(async (ctx) => {
			const gift = await ctx.db.get("gifts", giftId);
			const grant = gift?.plusGrant;
			if (grant?.state !== "revoking") {
				throw new Error("the month should be being revoked");
			}
			await ctx.db.patch("gifts", giftId, {
				plusGrant: { ...grant, attempts: 4, nextTryAt: REFUNDED },
			});
		});
		vi.setSystemTime(REFUNDED + OVERDUE_MS + MINUTE_MS);
		await sweep(recipient);
		expect(await pendingRevokes(recipient)).toBe(1);
		await jobsDie(recipient);
		vi.setSystemTime(Date.now() + OVERDUE_MS + MINUTE_MS);
		await sweep(recipient);
		await runAll(recipient);

		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(await plusMonth(recipient, second)).toBe("started");
	});

	it("holds the queue past the month's end when the hold outlasts it", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		const giftId = await giftIdOf(recipient, first);
		const endsAt = await recipient.root.run(async (ctx) => {
			const grant = (await ctx.db.get("gifts", giftId))?.plusGrant;
			if (grant?.state !== "granted") {
				throw new Error("the month should be running");
			}
			return grant.endsAt;
		});
		vi.setSystemTime(endsAt - 12 * MINUTE_MS);
		await claim(recipient, second);
		rc.failRevokes(1);

		await refund(giver, "evt_r1", "txn_1");
		vi.advanceTimersByTime(1);
		await recipient.root.finishInProgressScheduledFunctions();
		vi.advanceTimersByTime(30_000); // try 1 works, held 15 minutes
		await recipient.root.finishInProgressScheduledFunctions();
		expect(rc.revokes).toHaveLength(2);

		// The month's end passes while the hold still runs.
		vi.setSystemTime(endsAt + MINUTE_MS);
		await sweep(recipient);
		expect(await plusMonth(recipient, second)).toBe("waiting");

		await runAll(recipient);
		expect(await plusMonth(recipient, second)).toBe("started");
	});

	it("makes a month claimed past the end but during the hold wait for it", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		const third = await buyGift(giver, "txn_3");
		await claim(recipient, first);
		await runAll(recipient);
		const giftId = await giftIdOf(recipient, first);
		const endsAt = await recipient.root.run(async (ctx) => {
			const grant = (await ctx.db.get("gifts", giftId))?.plusGrant;
			if (grant?.state !== "granted") {
				throw new Error("the month should be running");
			}
			return grant.endsAt;
		});
		vi.setSystemTime(endsAt - 12 * MINUTE_MS);
		rc.failRevokes(1);

		await refund(giver, "evt_r1", "txn_1");
		vi.advanceTimersByTime(1);
		await recipient.root.finishInProgressScheduledFunctions();
		vi.advanceTimersByTime(30_000); // try 1 works, held 15 minutes
		await recipient.root.finishInProgressScheduledFunctions();
		expect(rc.revokes).toHaveLength(2);

		vi.setSystemTime(endsAt + MINUTE_MS);
		await claim(recipient, second); // nothing waits: claimed straight
		expect(await plusMonth(recipient, second)).toBe("waiting");
		await claim(recipient, third); // one waits: the queue's own check
		expect(await plusMonth(recipient, second)).toBe("waiting");
		expect(rc.grants).toEqual([]); // the first month's revoked, none granted since

		await runAll(recipient);
		expect(await plusMonth(recipient, second)).toBe("started");
		expect(await plusMonth(recipient, third)).toBe("waiting");
	});

	it("holds the queue after a retry worked, so an earlier try landing late ends nothing new", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		rc.failRevokes(1); // try 0 times out on our side

		await refund(giver, "evt_r1", "txn_1");
		vi.advanceTimersByTime(1);
		await recipient.root.finishInProgressScheduledFunctions();
		vi.advanceTimersByTime(30_000); // try 1 works
		await recipient.root.finishInProgressScheduledFunctions();
		expect(rc.revokes).toHaveLength(2);
		expect(await plusMonth(recipient, second)).toBe("waiting");
		await sweep(recipient); // nor does the sweep start it meanwhile
		expect(await plusMonth(recipient, second)).toBe("waiting");

		// RevenueCat applies try 0 after all, a minute on.
		vi.advanceTimersByTime(MINUTE_MS);
		await revokePromotionalEntitlement(
			recipient.profileId,
			PLUS_ENTITLEMENT_ID
		);
		await runAll(recipient);

		expect(await plusMonth(recipient, second)).toBe("started");
		expect(rc.grants).toHaveLength(1); // the second month's, still there
	});

	it("is found by the sweep with no other month waiting, so Plus still ends early", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		await runAll(recipient);
		expect(rc.grants).toHaveLength(1);

		await refund(giver, "evt_r1", "txn_1");
		const REFUNDED = Date.now();
		await jobsDie(recipient);
		vi.setSystemTime(REFUNDED + OVERDUE_MS + MINUTE_MS);
		await sweep(recipient);
		await runAll(recipient);

		expect(rc.revokes).toEqual([revokeOf(recipient)]);
		expect(rc.grants).toEqual([]);
	});
});

describe("a refunded Plus month with nothing to revoke (#1031)", () => {
	it("revokes nothing once its run stopped", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		rc.failGrants(5);
		await claim(recipient, code);
		await runAll(recipient);
		expect(rc.grants).toEqual([]);

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		expect(rc.revokes).toEqual([]);
		expect(await claim(recipient, code)).toEqual(CANCELLED);
		await runAll(recipient);
		expect(rc.grantRequests).toHaveLength(5);
	});

	it("revokes nothing once it ended, even with another month running", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		vi.setSystemTime(oneMonthAfter(NOW) + HOUR_MS);
		await sweep(recipient);
		await runAll(recipient);
		expect(await plusMonth(recipient, second)).toBe("started");

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		expect(rc.revokes).toEqual([]);
		expect(await refundRows(giver)).toHaveLength(1);
		expect(rc.grants).toContainEqual(
			expect.objectContaining({
				expiresAt: oneMonthAfter(oneMonthAfter(NOW) + HOUR_MS),
			})
		);
	});
});

describe("a refunded month's revoke still failing near the month's end (#1031)", () => {
	it("is given up before the end, so a late retry never ends the next month", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		const END = oneMonthAfter(NOW);
		vi.setSystemTime(END - 20 * MINUTE_MS);
		rc.failRevokes(4);

		await refund(giver, "evt_r1", "txn_1");
		// The first try and its retries, one at a time: 20, 19.5, 17.5 and
		// 7.5 minutes before the end.
		for (const wait of [1, 30_000, 2 * MINUTE_MS, 10 * MINUTE_MS]) {
			vi.advanceTimersByTime(wait);
			await recipient.root.finishInProgressScheduledFunctions();
		}
		// The month is over; the sweep moves the queue on before any later retry.
		vi.setSystemTime(END + MINUTE_MS);
		await sweep(recipient);
		await runAll(recipient);

		expect(rc.revokes).toHaveLength(3);
		expect(await plusMonth(recipient, second)).toBe("started");
		expect(rc.grants.filter((g) => g.expiresAt > END)).toHaveLength(1);
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining("last minutes"),
			expect.anything()
		);
	});
});

describe("a Plus month refunded in its last minutes (#1031)", () => {
	it("isn't revoked once the next month has started: that would end both", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await runAll(recipient);
		await claim(recipient, second);
		// RevenueCat reports the first month over a few minutes early.
		const NEAR_END = oneMonthAfter(NOW) - 5 * 60 * 1000;
		vi.setSystemTime(NEAR_END);
		await plusEnds(recipient);
		vi.advanceTimersByTime(1); // the second month's first try only
		await recipient.root.finishInProgressScheduledFunctions();
		expect(await plusMonth(recipient, second)).toBe("started");

		await refund(giver, "evt_r1", "txn_1");
		await runAll(recipient);

		expect(await refundRows(giver)).toHaveLength(1);
		expect(rc.revokes).toEqual([]);
		expect(rc.grants).toContainEqual({
			...revokeOf(recipient),
			expiresAt: oneMonthAfter(NEAR_END),
		});
	});
});

describe("a waiting Plus month refunded (#1031)", () => {
	it("leaves the queue, the others keep their order, and nothing is revoked", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const codes = [
			await buyGift(giver, "txn_1"),
			await buyGift(giver, "txn_2"),
			await buyGift(giver, "txn_3"),
		];
		plus.holders.add(recipient.profileId);
		for (const [i, code] of codes.entries()) {
			vi.setSystemTime(NOW + i * HOUR_MS);
			await claim(recipient, code);
		}

		await refund(giver, "evt_r2", "txn_2");
		await runAll(recipient);
		expect(rc.revokes).toEqual([]);
		// The claim screen of an old build: it never started.
		expect(await plusMonth(recipient, codes[1] ?? "")).toBe("not_started");
		// A new build's: cancelled, as it is for anyone else.
		expect(await preview(recipient, codes[1] ?? "")).toEqual(CANCELLED);
		expect(await claim(recipient, codes[1] ?? "")).toEqual(CANCELLED);
		expect(await waiting(recipient)).toEqual([
			{ claimedAt: NOW },
			{ claimedAt: NOW + 2 * HOUR_MS },
		]);

		await plusEnds(recipient);
		await runAll(recipient);
		expect(await plusMonth(recipient, codes[0] ?? "")).toBe("started");
		expect(rc.grants).toHaveLength(1);
		expect(await waiting(recipient)).toEqual([
			{ claimedAt: NOW + 2 * HOUR_MS },
		]);
	});

	it("is skipped when it was next in line", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		plus.holders.add(recipient.profileId);
		await claim(recipient, first);
		vi.setSystemTime(NOW + HOUR_MS);
		await claim(recipient, second);

		await refund(giver, "evt_r1", "txn_1");
		await plusEnds(recipient);
		await runAll(recipient);

		expect(await plusMonth(recipient, second)).toBe("started");
		expect(rc.grants).toHaveLength(1);
		expect(await waiting(recipient)).toEqual([]);
	});
});

describe("Plus-month refunds and the repeated-refund flag (#1031)", () => {
	it("counts on the giver, with a credit gift's or another month's", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const month = await buyGift(giver, "txn_1");
		await buyGift(giver, "txn_2", CREDIT_GIFT);
		await claim(recipient, month);
		await runAll(recipient);

		await refund(giver, "evt_r1", "txn_1");
		expect(await flaggedAt(giver)).toBeUndefined();
		await refund(giver, "evt_r2", "txn_2", CREDIT_GIFT);
		expect(await flaggedAt(giver)).toBe(Date.now());
		expect(await flaggedAt(recipient)).toBeUndefined();
	});
});
