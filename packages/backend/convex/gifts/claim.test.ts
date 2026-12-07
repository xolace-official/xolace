// @vitest-environment edge-runtime
/**
 * Claiming a credit gift by its code (#1025), through the functions the app
 * calls, with RevenueCat's REST API stubbed and the real rate limiter.
 * Failure modes: a claim grants twice (again, or two at once); the giver
 * claims their own gift; an unknown, claimed, cancelled or refunded code is
 * claimed, or refused under the wrong code; a code typed in lower case or
 * without its dash isn't found; guesses aren't counted, so codes can be
 * brute-forced; the giver's list says who claimed, or when.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { stubRevenueCat } from "../credits/packs.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
// What the server tells PostHog: each claim's event, or a capture that fails.
const posthog = vi.hoisted(() => ({
	captured: [] as { event: string; properties?: Record<string, unknown> }[],
	fails: false,
}));
vi.mock("../posthog", () => ({
	posthog: {
		capture: async (
			_ctx: unknown,
			e: { event: string; properties?: Record<string, unknown> }
		) => {
			if (posthog.fails) {
				throw new Error("PostHog is down");
			}
			posthog.captured.push(e);
		},
	},
}));
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
// Account deletion's push teardown: the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const GIFT = "xolace_gift_credits_240";
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 7, 12));
	rc = stubRevenueCat();
	posthog.captured = [];
	posthog.fails = false;
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

/** A giver and a recipient on one backend, with the rate limiter mounted. */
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
	productId = GIFT
) {
	rc.buy(giver.profileId, { productId, transactionId });
	await giver.t.action(api.gifts.give.recordPurchases, {});
	// Newest first: the one just bought.
	const [gift] = await giver.t.query(api.gifts.give.given, {});
	if (!gift) {
		throw new Error("the gift should be recorded");
	}
	return gift.code;
}

const claim = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.claim, { code });
const preview = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.preview, { code });
const purchased = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).purchased;

describe("claiming a credit gift (#1025)", () => {
	it("adds its credits to the recipient's purchased credits", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);

		expect(await claim(recipient, code)).toEqual({
			claimed: true,
			gift: { credits: 240, kind: "credits" },
			ok: true,
		});
		expect(await purchased(recipient)).toBe(240);
		expect(await purchased(giver)).toBe(0);
	});
});

describe("a claim grants once (#1025)", () => {
	it("grants nothing more for the same code again, whoever tries", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const other = await asNewUser(3, giver.root);
		const code = await buyGift(giver);
		await claim(recipient, code);

		// The claimer's own retry reads as theirs, as when its answer was lost.
		const theirs = {
			claimed: true,
			gift: { credits: 240, kind: "credits" },
			ok: true,
		};
		expect(await claim(recipient, code)).toEqual(theirs);
		expect(await preview(recipient, code)).toEqual(theirs);
		const again = { code: "gift_already_claimed", ok: false };
		expect(await claim(other, code)).toEqual(again);
		expect(await preview(other, code)).toEqual(again);
		expect(await purchased(recipient)).toBe(240);
		expect(await purchased(other)).toBe(0);
	});

	it("gives a gift to one of two people claiming it at once", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const other = await asNewUser(3, giver.root);
		const code = await buyGift(giver);

		const results = await Promise.all([
			claim(recipient, code),
			claim(other, code),
		]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect((await purchased(recipient)) + (await purchased(other))).toBe(240);
	});

	it("shows the credits as a gift in the recipient's activity", async () => {
		const { giver, recipient } = await giverAndRecipient();
		await claim(recipient, await buyGift(giver));

		const activity = await recipient.t.query(api.credits.activity.mine, {});
		expect(activity).toContainEqual(
			expect.objectContaining({ credits: 240, kind: "gift" })
		);
	});
});

describe("codes that can't be claimed (#1025)", () => {
	const setStatus = (
		user: SeededUser,
		code: string,
		status: Doc<"gifts">["status"]
	) =>
		user.root.run(async (ctx) => {
			const gift = await ctx.db
				.query("gifts")
				.withIndex("by_code", (q) => q.eq("code", code))
				.unique();
			if (gift) {
				await ctx.db.patch("gifts", gift._id, { status });
			}
		});

	it("refuses an unknown code, and anything that can't be a code", async () => {
		const { recipient } = await giverAndRecipient();
		const unknown = { code: "gift_code_unknown", ok: false };
		for (const typed of ["K7QX-29PM", "", "K7QX", "K7QX-29PM-2", "O0I1-L2PM"]) {
			expect(await claim(recipient, typed)).toEqual(unknown);
		}
		expect(await preview(recipient, "K7QX-29PM")).toEqual(unknown);
	});

	it("refuses a cancelled or refunded gift, and grants nothing", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const cancelled = await buyGift(giver, "txn_1");
		const refunded = await buyGift(giver, "txn_2");
		await setStatus(giver, cancelled, "cancelled");
		await setStatus(giver, refunded, "refunded");

		for (const code of [cancelled, refunded]) {
			expect(await preview(recipient, code)).toEqual({
				code: "gift_cancelled",
				ok: false,
			});
			expect(await claim(recipient, code)).toEqual({
				code: "gift_cancelled",
				ok: false,
			});
		}
		expect(await purchased(recipient)).toBe(0);
	});

	it("refuses the giver's own gift, which stays claimable", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);

		const own = { code: "gift_own", ok: false };
		expect(await preview(giver, code)).toEqual(own);
		expect(await claim(giver, code)).toEqual(own);
		expect(await purchased(giver)).toBe(0);
		expect((await claim(recipient, code)).ok).toBe(true);
	});

	it("refuses a caller who isn't signed in", async () => {
		const { giver } = await giverAndRecipient();
		const code = await buyGift(giver);
		await expect(
			giver.root.mutation(api.gifts.claim.claim, { code })
		).rejects.toThrow();
		await expect(
			giver.root.mutation(api.gifts.claim.preview, { code })
		).rejects.toThrow();
	});
});

describe("a code as people type it (#1025)", () => {
	it("finds the gift whatever the case, spacing or dash", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		const bare = code.replace("-", "");

		for (const typed of [
			code.toLowerCase(),
			bare,
			` ${bare.slice(0, 4)} ${bare.slice(4)} `,
			`${bare.slice(0, 4)}–${bare.slice(4)}`,
		]) {
			expect(await preview(recipient, typed)).toEqual({
				claimed: false,
				gift: { credits: 240, kind: "credits" },
				ok: true,
			});
		}
		expect((await claim(recipient, bare.toLowerCase())).ok).toBe(true);
	});
});

describe("seeing a gift before claiming it (#1025)", () => {
	it("says what it gives, and claims nothing", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1", "xolace_gift_credits_1200");

		expect(await preview(recipient, code)).toEqual({
			claimed: false,
			gift: { credits: 1200, kind: "credits" },
			ok: true,
		});
		expect(await purchased(recipient)).toBe(0);
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			expect.objectContaining({ claimed: false }),
		]);
	});
});

describe("guessing codes (#1025)", () => {
	it("counts every try, right or wrong, per person", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const other = await asNewUser(3, giver.root);
		const code = await buyGift(giver);

		for (let i = 0; i < 10; i++) {
			expect((await claim(recipient, "K7QX-29PM")).ok).toBe(false);
		}
		const limited = { code: "rate_limited", ok: false };
		expect(await claim(recipient, code)).toEqual(limited);
		expect(await preview(recipient, code)).toEqual(limited);
		expect(await purchased(recipient)).toBe(0);
		// Someone else's tries are their own.
		expect((await claim(other, code)).ok).toBe(true);

		// Tries come back with time.
		vi.setSystemTime(Date.now() + 60 * 60 * 1000);
		expect(await claim(recipient, code)).toEqual({
			code: "gift_already_claimed",
			ok: false,
		});
	});
});

describe("what the giver learns (#1025)", () => {
	it("sees claimed, and nothing about who claimed it or when", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		const [before] = await giver.t.query(api.gifts.give.given, {});
		vi.setSystemTime(Date.UTC(2026, 11, 8, 9));
		await claim(recipient, code);

		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			{ ...before, claimed: true },
		]);
	});

	it("a deleted giver's gift can still be claimed", async () => {
		vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await deleteAccount(giver);

		expect((await claim(recipient, code)).ok).toBe(true);
		expect(await purchased(recipient)).toBe(240);
	});
});

describe("a claimer's account deletion (#1025; the rest is #1033)", () => {
	it("leaves the gift claimed, without naming its claimer", async () => {
		vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await claim(recipient, code);

		await deleteAccount(recipient);

		const gift = await giver.root.run((ctx) =>
			ctx.db
				.query("gifts")
				.withIndex("by_code", (q) => q.eq("code", code))
				.unique()
		);
		expect(gift).toMatchObject({ status: "claimed" });
		expect(gift?.claimerProfileId).toBeUndefined();
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			expect.objectContaining({ claimed: true }),
		]);
	});
});

describe("what PostHog hears about a claim (#1025)", () => {
	it("a claim's kind, a refusal's reason, and never the code", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await claim(giver, code);
		await claim(recipient, code);

		expect(posthog.captured).toEqual([
			{
				distinctId: giver.profileId,
				event: "gift_claim_refused",
				properties: { reason: "gift_own" },
			},
			{
				distinctId: recipient.profileId,
				event: "gift_claimed",
				properties: { kind: "credits" },
			},
		]);
		expect(JSON.stringify(posthog.captured)).not.toContain(code);
	});

	it("keeps the claim when the capture fails", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		posthog.fails = true;
		vi.spyOn(console, "error").mockImplementation(() => undefined);

		expect((await claim(recipient, code)).ok).toBe(true);
		expect(await purchased(recipient)).toBe(240);
		vi.restoreAllMocks();
	});
});

/** Account deletion past its grace period, until the drain is done. */
async function deleteAccount(user: SeededUser) {
	await user.root.run((ctx) =>
		ctx.db.patch("users", user.userId, { accountStatus: "purging" })
	);
	await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
		userId: user.userId,
	});
}
