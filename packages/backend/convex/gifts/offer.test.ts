// @vitest-environment edge-runtime
/**
 * The gift offer's server facts (#1035), through the functions the app calls:
 * what `gifts.offer.context` says, and the shows and dismissals the app
 * records. The decision itself is the app's (`gift-offer-policy.ts`).
 * Failure modes: a moment is offered outside its window, or again after it
 * was offered; a reinstall forgets the 30-day gap or the dismissals because
 * they lived on the phone; a show doesn't count against the Plus offer's
 * budget; the age or safeguard facts read wrong; someone records a show or
 * a dismissal on another user's offer; the rows outlive a wipe; an outreach
 * path learns to send it.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { outreachIntentValidator } from "../outreach/validators";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	GIFT_OFFER_LETTER_WINDOW_MS,
	GIFT_OFFER_PAID_FROM_MS,
	GIFT_OFFER_PAID_UNTIL_MS,
	GIFT_OFFER_PASSED_AFTER_MS,
} from "./offer";

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const rc = vi.hoisted(() => ({
	subscriptions: [] as {
		entitlementIds?: string[];
		originalPurchasedAtMs?: number;
		periodType?: string;
		purchasedAtMs: number;
		refundedAtMs?: number;
		renewalNumber?: number;
		store: string;
	}[],
}));
const analytics = vi.hoisted(() => ({ fail: false }));
const captured = vi.hoisted(
	() => [] as { event: string; properties: Record<string, unknown> }[]
);

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", () => ({
	posthog: {
		capture: async (
			_ctx: unknown,
			e: { event: string; properties: Record<string, unknown> }
		) => {
			if (analytics.fail) {
				throw new Error("PostHog is down");
			}
			captured.push({ event: e.event, properties: e.properties });
		},
	},
}));
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", () => ({
	revenuecat: {
		getActiveSubscriptions: async () => rc.subscriptions,
		hasEntitlement: async () => false,
		registerRoutes: () => {},
	},
}));

/** Monday 7 December 2026, noon UTC: inside the December holidays. */
const DECEMBER = Date.UTC(2026, 11, 7, 12);
/** Monday 16 March 2026: no season. */
const MARCH = Date.UTC(2026, 2, 16, 12);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(MARCH);
	rc.subscriptions = [];
	captured.length = 0;
	analytics.fail = false;
});

afterEach(() => {
	vi.useRealTimers();
});

const context = (u: SeededUser) => u.t.query(api.gifts.offer.context, {});

async function completedSession(u: SeededUser) {
	const id = await seedSession(u.root, u.profileId, {
		completedAt: Date.now(),
		state: "completed",
	});
	await u.root.run(async (ctx) => {
		const profile = await ctx.db.get("emotional_profiles", u.profileId);
		await ctx.db.patch("emotional_profiles", u.profileId, {
			sessionCount: (profile?.sessionCount ?? 0) + 1,
		});
	});
	return id;
}

const declareBorn = (u: SeededUser, dateOfBirth: string) =>
	u.t.mutation(api.age.declarations.declare, {
		dateOfBirth,
		platform: "ios",
		promptVersion: "1",
		surface: "letters",
	});

const sendLetter = (
	u: SeededUser,
	status: "waiting" | "held" = "waiting",
	at = Date.now()
) =>
	u.root.run((ctx) =>
		ctx.db.insert("letters", {
			createdAt: at,
			language: "en",
			senderProfileId: u.profileId,
			status,
			text: "You are not alone in this, whoever you are. Be gentle tonight.",
		})
	);

const buyPack = (
	u: SeededUser,
	at: number,
	source: "webhook" | "claim" = "webhook"
) =>
	u.root.run((ctx) =>
		ctx.db.insert("credit_pack_grants", {
			credits: 240,
			emotionalProfileId: u.profileId,
			grantedAt: at,
			productId: "xolace_credits_240",
			source,
			transactionId: `tx-${at}`,
		})
	);

const refundPack = (u: SeededUser, at: number) =>
	u.root.run((ctx) =>
		ctx.db.insert("credit_pack_refunds", {
			emotionalProfileId: u.profileId,
			eventId: `refund-${at}`,
			productId: "xolace_credits_240",
			refundedAt: Date.now(),
			requested: 240,
			takenBack: 240,
			transactionId: `tx-${at}`,
		})
	);

const plusFrom = (
	start: { originalPurchasedAtMs?: number; purchasedAtMs: number },
	more: {
		periodType?: string;
		refundedAtMs?: number;
		renewalNumber?: number;
		store?: string;
	} = {}
) => {
	rc.subscriptions = [
		{
			entitlementIds: ["xolace-plus"],
			periodType: "NORMAL",
			store: "APP_STORE",
			...start,
			...more,
		},
	];
};

type Moment = "letter_sent" | "paid_recently" | "gifting_season";

const recordShow = (u: SeededUser, moment: Moment) =>
	u.t.mutation(api.gifts.offer.shown, { moment });

/**
 * Show the offer as the app would: to an adult, at an open moment. Opens the
 * moment first when it isn't (a letter just sent, a pack bought four days
 * ago); the season can't be opened, so set the clock for it.
 */
async function show(u: SeededUser, moment: Moment) {
	const before = await context(u);
	if (before?.ageStatus !== "adult") {
		await declareBorn(u, "1990-04-02");
	}
	if (!before?.candidates.includes(moment)) {
		if (moment === "letter_sent") {
			await sendLetter(u);
		} else if (moment === "paid_recently") {
			await buyPack(u, Date.now() - 4 * DAY_MS);
		}
	}
	const offerId = await recordShow(u, moment);
	if (offerId === null) {
		throw new Error(`The offer may not show at ${moment}`);
	}
	return offerId;
}

describe("gifts.offer.context", () => {
	it("starts with nothing shown, no session done and no age known", async () => {
		const u = await asNewUser();
		expect(await context(u)).toEqual({
			ageStatus: "unknown",
			candidates: [],
			completedSessions: 0,
			dismissalCount: 0,
			holidayWindow: false,
			lastShownAt: null,
			lastShownSessionId: null,
			now: MARCH,
			previousSessionId: null,
			safeguardActive: false,
			season: null,
			sessionId: null,
		});
	});

	it("reads the declared age and the completed sessions", async () => {
		const u = await asNewUser();
		await declareBorn(u, "1990-04-02");
		const first = await completedSession(u);
		const second = await completedSession(u);
		expect(await context(u)).toMatchObject({
			ageStatus: "adult",
			completedSessions: 2,
			previousSessionId: first,
			sessionId: second,
		});

		const teen = await asNewUser(2, u.root);
		await declareBorn(teen, "2010-06-01");
		expect((await context(teen))?.ageStatus).toBe("13_17");
	});

	it("says a safeguard is active while the session in play escalated", async () => {
		const u = await asNewUser();
		await seedSession(u.root, u.profileId, { safeguardLevel: "elevated" });
		expect((await context(u))?.safeguardActive).toBe(true);
	});

	describe("letter_sent", () => {
		it("is a moment just after a letter was sent", async () => {
			const u = await asNewUser();
			await sendLetter(u);
			expect((await context(u))?.candidates).toEqual(["letter_sent"]);
		});

		it("passes once the letter is older than the window", async () => {
			const u = await asNewUser();
			await sendLetter(
				u,
				"waiting",
				Date.now() - GIFT_OFFER_LETTER_WINDOW_MS - 1
			);
			expect((await context(u))?.candidates).toEqual([]);
		});

		it("isn't one for a letter the check held back", async () => {
			const u = await asNewUser();
			await sendLetter(u, "held");
			expect((await context(u))?.candidates).toEqual([]);
		});

		it("isn't offered again for the same letter", async () => {
			const u = await asNewUser();
			await sendLetter(u, "waiting", Date.now() - MINUTE_MS);
			await show(u, "letter_sent");
			expect((await context(u))?.candidates).toEqual([]);
		});
	});

	describe("paid_recently", () => {
		it("opens three days after a pack was bought and closes after ten", async () => {
			const u = await asNewUser();
			await buyPack(u, Date.now() - GIFT_OFFER_PAID_FROM_MS + MINUTE_MS);
			expect((await context(u))?.candidates).toEqual([]);

			vi.setSystemTime(MARCH + MINUTE_MS);
			expect((await context(u))?.candidates).toEqual(["paid_recently"]);

			vi.setSystemTime(MARCH + GIFT_OFFER_PAID_UNTIL_MS);
			expect((await context(u))?.candidates).toEqual([]);
		});

		it("counts a few days into a paid Plus subscription", async () => {
			const u = await asNewUser();
			rc.subscriptions = [
				{
					entitlementIds: ["xolace-plus"],
					originalPurchasedAtMs: Date.now() - 4 * DAY_MS,
					purchasedAtMs: Date.now() - 4 * DAY_MS,
					store: "APP_STORE",
				},
			];
			expect((await context(u))?.candidates).toEqual(["paid_recently"]);
		});

		it("dates Plus from when it first started, not its latest renewal", async () => {
			const u = await asNewUser();
			rc.subscriptions = [
				{
					entitlementIds: ["xolace-plus"],
					originalPurchasedAtMs: Date.now() - 40 * DAY_MS,
					purchasedAtMs: Date.now() - 4 * DAY_MS,
					store: "PLAY_STORE",
				},
			];
			expect((await context(u))?.candidates).toEqual([]);
		});

		it("counts a pack the app recorded before the webhook, but not one refunded", async () => {
			const u = await asNewUser();
			const at = Date.now() - 4 * DAY_MS;
			// The app checked their store purchases first (`source: "claim"`).
			await buyPack(u, at, "claim");
			expect((await context(u))?.candidates).toEqual(["paid_recently"]);
			await refundPack(u, at);
			expect((await context(u))?.candidates).toEqual([]);
		});

		it("doesn't count a free trial or refunded Plus", async () => {
			const u = await asNewUser();
			const start = {
				originalPurchasedAtMs: Date.now() - 4 * DAY_MS,
				purchasedAtMs: Date.now() - 4 * DAY_MS,
			};
			plusFrom(start, { periodType: "TRIAL" });
			expect((await context(u))?.candidates).toEqual([]);
			plusFrom(start, { refundedAtMs: Date.now() - DAY_MS });
			expect((await context(u))?.candidates).toEqual([]);
		});

		it("never dates Plus by a renewal, even without its original start", async () => {
			const u = await asNewUser();
			plusFrom(
				{ purchasedAtMs: Date.now() - 4 * DAY_MS },
				{ renewalNumber: 3 }
			);
			expect((await context(u))?.candidates).toEqual([]);
			plusFrom(
				{ purchasedAtMs: Date.now() - 4 * DAY_MS },
				{ renewalNumber: 1 }
			);
			expect((await context(u))?.candidates).toEqual(["paid_recently"]);
		});

		it("doesn't count Plus they didn't pay for (a gift or a staff grant)", async () => {
			const u = await asNewUser();
			rc.subscriptions = [
				{
					entitlementIds: ["xolace-plus"],
					originalPurchasedAtMs: Date.now() - 4 * DAY_MS,
					purchasedAtMs: Date.now() - 4 * DAY_MS,
					store: "PROMOTIONAL",
				},
			];
			expect((await context(u))?.candidates).toEqual([]);
		});
	});

	describe("gifting_season", () => {
		it("is a moment once per season, in the season's holiday window", async () => {
			vi.setSystemTime(DECEMBER);
			const u = await asNewUser();
			expect(await context(u)).toMatchObject({
				candidates: ["gifting_season"],
				holidayWindow: true,
				season: "december_holidays",
			});

			await show(u, "gifting_season");
			vi.setSystemTime(DECEMBER + 20 * DAY_MS);
			expect(await context(u)).toMatchObject({
				candidates: [],
				holidayWindow: true,
				season: "december_holidays",
			});
		});

		it("reads the season on the user's own calendar", async () => {
			// 23:30 UTC on 30 November is already 1 December in Tokyo.
			vi.setSystemTime(Date.UTC(2026, 10, 30, 23, 30));
			const u = await asNewUser();
			expect((await context(u))?.season).toBeNull();
			await u.root.run(async (ctx) => {
				const prefs = await ctx.db
					.query("preferences")
					.withIndex("by_profile", (q) =>
						q.eq("emotionalProfileId", u.profileId)
					)
					.unique();
				if (prefs) {
					await ctx.db.patch("preferences", prefs._id, {
						notifications: { ...prefs.notifications, timezone: "Asia/Tokyo" },
					});
				}
			});
			expect((await context(u))?.season).toBe("december_holidays");
		});

		it("ranks a letter just sent above the season", async () => {
			vi.setSystemTime(DECEMBER);
			const u = await asNewUser();
			await buyPack(u, Date.now() - 4 * DAY_MS);
			await sendLetter(u);
			expect((await context(u))?.candidates).toEqual([
				"letter_sent",
				"gifting_season",
				"paid_recently",
			]);
		});
	});
});

describe("recording shows and dismissals", () => {
	it("records nothing at a moment that isn't open", async () => {
		const u = await asNewUser();
		await declareBorn(u, "1990-04-02");
		expect(await recordShow(u, "letter_sent")).toBeNull();
		expect(await recordShow(u, "gifting_season")).toBeNull();
		expect((await context(u))?.lastShownAt).toBeNull();
	});

	it("records nothing at a moment another device already showed", async () => {
		const u = await asNewUser();
		await show(u, "letter_sent");
		vi.setSystemTime(MARCH + MINUTE_MS);
		expect(await recordShow(u, "letter_sent")).toBeNull();
		expect((await context(u))?.lastShownAt).toBe(MARCH);
	});

	it("records nothing while a safeguard is active", async () => {
		const u = await asNewUser();
		await declareBorn(u, "1990-04-02");
		await sendLetter(u);
		await seedSession(u.root, u.profileId, { safeguardLevel: "crisis" });
		expect(await recordShow(u, "letter_sent")).toBeNull();
		expect(captured.filter((e) => e.event === "gift_offer_shown")).toEqual([]);
	});

	it("records nothing for someone under 18 or who hasn't given an age", async () => {
		const unknown = await asNewUser();
		await sendLetter(unknown);
		expect(await recordShow(unknown, "letter_sent")).toBeNull();

		const teen = await asNewUser(2, unknown.root);
		await declareBorn(teen, "2010-06-01");
		await sendLetter(teen);
		expect(await recordShow(teen, "letter_sent")).toBeNull();
	});

	it("keeps the last show and the session it showed in", async () => {
		const u = await asNewUser();
		const session = await completedSession(u);
		await sendLetter(u);
		await show(u, "letter_sent");
		expect(await context(u)).toMatchObject({
			dismissalCount: 0,
			lastShownAt: MARCH,
			lastShownSessionId: session,
		});
	});

	it("counts a dismissal, but not an offer they opened", async () => {
		const u = await asNewUser();
		const opened = await show(u, "paid_recently");
		await u.t.mutation(api.gifts.offer.opened, { offerId: opened });
		await u.t.mutation(api.gifts.offer.dismissed, { offerId: opened });
		expect((await context(u))?.dismissalCount).toBe(0);

		vi.setSystemTime(MARCH + 31 * DAY_MS);
		const passed = await show(u, "paid_recently");
		await u.t.mutation(api.gifts.offer.dismissed, { offerId: passed });
		await u.t.mutation(api.gifts.offer.dismissed, { offerId: passed });
		expect((await context(u))?.dismissalCount).toBe(1);
	});

	it("counts a show never opened as a dismissal once the card is long gone", async () => {
		const u = await asNewUser();
		// The app closed before the card timed out: no dismissal was recorded.
		await show(u, "paid_recently");
		expect((await context(u))?.dismissalCount).toBe(0);

		vi.setSystemTime(MARCH + GIFT_OFFER_PASSED_AFTER_MS);
		expect((await context(u))?.dismissalCount).toBe(1);
	});

	it("survives a reinstall: the facts live on the account, not the phone", async () => {
		const u = await asNewUser();
		const offer = await show(u, "paid_recently");
		await u.t.mutation(api.gifts.offer.dismissed, { offerId: offer });
		// A fresh install signs the same identity in again.
		const again = await asNewUser(1, u.root);
		expect(await context(again)).toMatchObject({
			dismissalCount: 1,
			lastShownAt: MARCH,
		});
	});

	it("refuses another user's offer", async () => {
		const u = await asNewUser();
		const offer = await show(u, "paid_recently");
		const other = await asNewUser(2, u.root);
		await expect(
			other.t.mutation(api.gifts.offer.dismissed, { offerId: offer })
		).rejects.toThrow();
		await expect(
			other.t.mutation(api.gifts.offer.opened, { offerId: offer })
		).rejects.toThrow();
		expect((await context(u))?.dismissalCount).toBe(0);
	});

	it("sends a show to analytics with only its moment; the taps are the app's", async () => {
		const u = await asNewUser();
		const offer = await show(u, "letter_sent");
		await u.t.mutation(api.gifts.offer.dismissed, { offerId: offer });
		expect(captured.filter((e) => e.event.startsWith("gift_offer"))).toEqual([
			{ event: "gift_offer_shown", properties: { moment: "letter_sent" } },
		]);
	});

	it("records the show even when analytics fails", async () => {
		const u = await asNewUser();
		analytics.fail = true;
		await show(u, "paid_recently");
		expect((await context(u))?.lastShownAt).toBe(MARCH);
	});

	it("tells the Plus offer which session a gift offer showed in", async () => {
		const u = await asNewUser();
		const session = await completedSession(u);
		expect(
			(await u.t.query(api.plusOffers.offerContext, {}))?.giftOfferSessionId
		).toBeNull();
		await show(u, "paid_recently");
		expect(
			(await u.t.query(api.plusOffers.offerContext, {}))?.giftOfferSessionId
		).toBe(session);
	});

	it("forgets every show and dismissal on a data wipe", async () => {
		const u = await asNewUser();
		const offer = await show(u, "paid_recently");
		await u.t.mutation(api.gifts.offer.dismissed, { offerId: offer });
		await u.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: u.profileId,
		});
		await vi.waitFor(async () =>
			expect(await context(u)).toMatchObject({
				dismissalCount: 0,
				lastShownAt: null,
			})
		);
	});
});

describe("never outreach", () => {
	it("has no outreach intent", () => {
		const intents = outreachIntentValidator.members.map((m) => m.value);
		expect(intents.filter((i) => /gift/i.test(i))).toEqual([]);
	});

	it("is named by no outreach, notification or channel code", () => {
		const convex = path.join(import.meta.dirname, "..");
		const senders = [
			"outreach",
			"notifications.ts",
			"followUps.ts",
			"dailyQuotes",
		]
			.map((p) => path.join(convex, p))
			.filter((p) => fs.existsSync(p))
			.flatMap((p) =>
				fs.statSync(p).isDirectory()
					? fs
							.readdirSync(p, { recursive: true })
							.map(String)
							.filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
							.map((f) => path.join(p, f))
					: [p]
			);
		expect(senders.length).toBeGreaterThan(10);
		const naming = senders.filter((f) =>
			/gift_offers|gifts\/offer|giftOffer/.test(fs.readFileSync(f, "utf8"))
		);
		expect(naming).toEqual([]);
	});

	it("reaches no push, email or Telegram code", () => {
		const source = fs.readFileSync(
			path.join(import.meta.dirname, "offer.ts"),
			"utf8"
		);
		const imports = [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
		expect(
			imports.filter((i) =>
				/outreach|notifications|push|telegram|email|scheduler/i.test(i)
			)
		).toEqual([]);
		expect(source).not.toMatch(/ctx\.scheduler/);
	});
});
