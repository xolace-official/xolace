// @vitest-environment edge-runtime
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

const GIFT_OFFER_REFERENCE = /gift_offers|gifts\/offer|giftOffer/;
const OUTREACH_INTENT = /outreach|notifications|push|telegram|email|scheduler/i;
const CTX_SCHEDULER = /ctx\.scheduler/;

const DAY_MS = 24 * 60 * 60 * 1000;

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
		capture: (
			_ctx: unknown,
			e: { event: string; properties: Record<string, unknown> }
		) => {
			if (analytics.fail) {
				return Promise.reject(new Error("PostHog is down"));
			}
			captured.push({ event: e.event, properties: e.properties });
			return Promise.resolve();
		},
	},
}));
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", () => ({
	revenuecat: {
		getActiveSubscriptions: async () => rc.subscriptions,
		hasEntitlement: async () => false,
		registerRoutes: () => undefined,
	},
}));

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

type Moment = "letter_sent" | "paid_recently" | "gifting_season";

const recordShow = (u: SeededUser, moment: Moment) =>
	u.t.mutation(api.gifts.offer.shown, { moment });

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
	it("says a safeguard is active while the session in play escalated", async () => {
		const u = await asNewUser();
		await seedSession(u.root, u.profileId, { safeguardLevel: "elevated" });
		expect((await context(u))?.safeguardActive).toBe(true);
	});
});

describe("recording shows and dismissals", () => {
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
			GIFT_OFFER_REFERENCE.test(fs.readFileSync(f, "utf8"))
		);
		expect(naming).toEqual([]);
	});

	it("reaches no push, email or Telegram code", () => {
		const source = fs.readFileSync(
			path.join(import.meta.dirname, "offer.ts"),
			"utf8"
		);
		const imports = [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
		expect(imports.filter((i) => OUTREACH_INTENT.test(i))).toEqual([]);
		expect(source).not.toMatch(CTX_SCHEDULER);
	});
});
