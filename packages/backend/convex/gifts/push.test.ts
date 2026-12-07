// @vitest-environment edge-runtime
/**
 * The giver's push when their gift is claimed (#1032), through the functions
 * the app calls and what they schedule, with what leaves for the giver's
 * devices (`sendPushToProfile`) recorded. Failure modes: no push, or a
 * second one (a retried claim, a repeated grant, a waiting month that later
 * starts); the push says who claimed it, or anything about their account; it
 * goes past the giver's switches or quiet hours; a deleted giver is told.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { stubRevenueCat } from "../credits/packs.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", () => ({ posthog: { capture: async () => null } }));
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
type Pushed = {
	emotionalProfileId: string;
	notification: { title?: string; body?: string; data?: unknown };
};
const pushes = vi.hoisted(() => ({ sent: [] as Pushed[] }));
// What leaves for a device; account deletion's push teardown does nothing,
// since the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
	sendPushToProfile: async (_ctx: unknown, args: Pushed) => {
		pushes.sent.push(args);
		return 1;
	},
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const CREDITS = "xolace_gift_credits_240";
const PLUS_MONTH = "xolace_gift_plus_month";
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 11, 7, 12));
	rc = stubRevenueCat();
	pushes.sent = [];
	plus.holders.clear();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

type Notifications = Doc<"preferences">["notifications"];

/** Sets some of `user`'s notification settings, the rest as they are. */
const setNotifications = (user: SeededUser, partial: Partial<Notifications>) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				notifications: { ...prefs.notifications, ...partial },
			});
		}
	});

/** A giver with notifications on, and a recipient, on one backend. */
async function giverAndRecipient() {
	const giver = await asNewUser();
	giver.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	const recipient = await asNewUser(2, giver.root);
	await setNotifications(giver, { enabled: true });
	return { giver, recipient };
}

/** The giver buys a gift; resolves to its code. */
async function buyGift(
	giver: SeededUser,
	productId = CREDITS,
	transactionId = "txn_1"
) {
	rc.buy(giver.profileId, { productId, transactionId });
	await giver.t.action(api.gifts.give.recordPurchases, {});
	const [gift] = await giver.t.query(api.gifts.give.given, {});
	if (!gift) {
		throw new Error("the gift should be recorded");
	}
	return gift.code;
}

const claim = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.claim, { code });
const giftIdOf = async (user: SeededUser, code: string) => {
	const gift = await user.root.run((ctx) =>
		ctx.db
			.query("gifts")
			.withIndex("by_code", (q) => q.eq("code", code))
			.unique()
	);
	if (!gift) {
		throw new Error("no gift with that code");
	}
	return gift._id;
};
/** Runs everything scheduled: grants, their retries, and pushes. */
const settle = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

/** The one push a giver gets, exactly as it leaves. */
const toldGiver = (giver: SeededUser) => ({
	emotionalProfileId: giver.profileId,
	notification: expect.objectContaining({
		data: { type: "gift_claimed" },
		title: "Your gift was claimed 💛",
	}),
});

describe("a credit gift claimed (#1032)", () => {
	it("pushes the giver once, however often it's claimed again", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);

		await claim(recipient, code);
		await claim(recipient, code);
		await settle(giver);

		expect(pushes.sent).toEqual([toldGiver(giver)]);
	});
});

describe("a Plus month claimed by a free user (#1032)", () => {
	it("pushes the giver once RevenueCat has granted it, not before, and once", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, PLUS_MONTH);
		// The first try fails: the month is still only being granted.
		rc.failGrants(1);

		await claim(recipient, code);
		await giver.root.finishInProgressScheduledFunctions();
		expect(pushes.sent).toEqual([]);

		await settle(giver);
		await giver.root.mutation(internal.gifts.plusMonth.granted, {
			giftId: await giftIdOf(giver, code),
		});
		await claim(recipient, code);
		await settle(giver);

		expect(rc.grants).toHaveLength(1);
		expect(pushes.sent).toEqual([toldGiver(giver)]);
	});
});

describe("a Plus month claimed by someone with Plus (#1032)", () => {
	it("pushes the giver when it's claimed, and not again when it starts", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, PLUS_MONTH);
		plus.holders.add(recipient.profileId);

		await claim(recipient, code);
		await settle(giver);
		expect(pushes.sent).toEqual([toldGiver(giver)]);

		// Their Plus ends: the waiting month is granted now.
		plus.holders.delete(recipient.profileId);
		await recipient.root.mutation(internal.premium.onEntitlementDeactivated, {
			appUserId: recipient.profileId,
			entitlementId: "xolace-plus",
			isSandbox: false,
			sourceEventType: "EXPIRATION",
		});
		await settle(giver);

		expect(rc.grants).toHaveLength(1);
		expect(pushes.sent).toEqual([toldGiver(giver)]);
	});
});

describe("what the giver's push says (#1032)", () => {
	it("names no one and says nothing about the account that claimed it", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await claim(recipient, code);
		await settle(giver);

		expect(pushes.sent.map((p) => p.notification)).toEqual([
			expect.objectContaining({
				data: { type: "gift_claimed" },
				title: "Your gift was claimed 💛",
			}),
		]);
		const said = JSON.stringify(pushes.sent);
		for (const leak of [recipient.profileId, recipient.userId, code]) {
			expect(said).not.toContain(leak);
		}
	});
});

describe("the giver's settings (#1032)", () => {
	it("sends nothing while the main switch is off", async () => {
		const { giver, recipient } = await giverAndRecipient();
		await setNotifications(giver, { enabled: false });
		await claim(recipient, await buyGift(giver));
		await settle(giver);

		expect(pushes.sent).toEqual([]);
	});

	it("has a Gifts switch, on until the giver turns it off, and then sends nothing", async () => {
		const { giver, recipient } = await giverAndRecipient();
		expect(await giver.t.query(api.gifts.settings.getPush, {})).toBe(true);

		await giver.t.mutation(api.gifts.settings.setPush, { on: false });
		await claim(recipient, await buyGift(giver));
		await settle(giver);

		expect(await giver.t.query(api.gifts.settings.getPush, {})).toBe(false);
		expect(pushes.sent).toEqual([]);
	});

	it("turned back on, lets the next push through", async () => {
		const { giver, recipient } = await giverAndRecipient();
		await giver.t.mutation(api.gifts.settings.setPush, { on: false });
		await giver.t.mutation(api.gifts.settings.setPush, { on: true });
		await claim(recipient, await buyGift(giver));
		await settle(giver);

		expect(pushes.sent).toEqual([toldGiver(giver)]);
	});

	it("keeps the Gifts switch when a client echoes the whole notifications object back", async () => {
		const { giver } = await giverAndRecipient();
		await giver.t.mutation(api.gifts.settings.setPush, { on: false });
		const prefs = await giver.t.query(api.preferences.get, {});
		if (!prefs) {
			throw new Error("no preferences");
		}
		await giver.t.mutation(api.preferences.update, {
			notifications: prefs.notifications,
		});

		expect(await giver.t.query(api.gifts.settings.getPush, {})).toBe(false);
	});

	it("waits out the giver's quiet hours, then sends once", async () => {
		const { giver, recipient } = await giverAndRecipient();
		// Reachable 17:00 to 23:59 only: noon UTC is quiet.
		await setNotifications(giver, {
			quietWindow: { dontReachAfter: 23, dontReachBefore: 17 },
			timezone: "UTC",
		});
		await claim(recipient, await buyGift(giver));
		// The push's own turn comes, at once, inside the quiet window.
		vi.advanceTimersByTime(1);
		await giver.root.finishInProgressScheduledFunctions();
		expect(pushes.sent).toEqual([]);

		vi.setSystemTime(Date.UTC(2026, 11, 7, 17));
		await settle(giver);
		expect(pushes.sent).toEqual([toldGiver(giver)]);
	});
});

describe("a giver whose account is gone (#1032)", () => {
	it("is told nothing when their account was deleted before the claim", async () => {
		vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await giver.root.run((ctx) =>
			ctx.db.patch("users", giver.userId, { accountStatus: "purging" })
		);
		await giver.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: giver.userId,
		});

		expect((await claim(recipient, code)).ok).toBe(true);
		await settle(giver);

		expect(pushes.sent).toEqual([]);
	});

	it("is told nothing while their account is on its way out", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await giver.root.run((ctx) =>
			ctx.db.patch("users", giver.userId, { accountStatus: "deleted" })
		);
		await claim(recipient, code);
		await settle(giver);

		expect(pushes.sent).toEqual([]);
	});
});
