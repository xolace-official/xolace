// @vitest-environment edge-runtime
/**
 * The public gift lookup (`POST /gifts/lookup`, #1037), read by
 * xolaceinc.com's gift page with no one signed in. Failure modes: an id, the
 * transaction, the product or a timestamp leaks; an unknown code answers
 * differently from a malformed one; a claimed, cancelled or refunded gift
 * reads as claimable; a deleted giver's name and note outlive them; anyone
 * but the website can call it; lookups aren't limited, so codes can be
 * enumerated; one visitor's guesses lock the page for everyone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { GIFT_CODE_ALPHABET } from "../lib/shared";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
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

const HOUR_MS = 60 * 60 * 1000;

/** The secret the website and this deployment share. */
const SECRET = "site-secret-for-tests";
/** A visitor's address, as the website passes it on. */
const VISITOR = "203.0.113.7";

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 7, 12));
	vi.stubEnv("GIFT_LOOKUP_SECRET", SECRET);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** A giver on a backend with the rate limiter mounted. */
async function aGiver() {
	const giver = await asNewUser();
	giver.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	return giver;
}

type GiftFields = Partial<Omit<Doc<"gifts">, "_id" | "_creationTime">>;

let txn = 0;

/** A gift `giver` bought, as recorded; resolves to its id. */
function aGift(giver: SeededUser, code: string, fields: GiftFields = {}) {
	txn += 1;
	return giver.root.run((ctx) =>
		ctx.db.insert("gifts", {
			code,
			createdAt: Date.now(),
			credits: 240,
			eventId: `evt_${txn}`,
			giverProfileId: giver.profileId,
			kind: "credits",
			productId: "xolace_gift_credits_240",
			source: "webhook",
			status: "unclaimed",
			transactionId: `txn_${txn}`,
			...fields,
		})
	);
}

const setStatus = (
	giver: SeededUser,
	giftId: Id<"gifts">,
	status: Doc<"gifts">["status"]
) => giver.root.run((ctx) => ctx.db.patch("gifts", giftId, { status }));

/** The gift page's call, with no one signed in: the code in the body, never the URL. */
const post = (
	giver: SeededUser,
	body: string,
	headers: Record<string, string> = siteHeaders(VISITOR)
) =>
	giver.root.fetch("/gifts/lookup", {
		body,
		headers: { "Content-Type": "application/json", ...headers },
		method: "POST",
	});
const lookup = (giver: SeededUser, code: string, visitor = VISITOR) =>
	post(giver, JSON.stringify({ code }), siteHeaders(visitor));

/** What the website sends: the shared secret and the visitor's address. */
function siteHeaders(visitor: string) {
	return { Authorization: `Bearer ${SECRET}`, "X-Visitor-Ip": visitor };
}

const NOT_FOUND = { error: "not_found" };

/** The `i`th two-letter combination of the alphabet, so each guess differs. */
const pair = (alphabet: string, i: number) =>
	`${alphabet[Math.floor(i / alphabet.length) % alphabet.length]}${alphabet[i % alphabet.length]}`;

describe("looking up a gift by its code (#1037)", () => {
	it("shows what it gives, who signed it, and that it can be claimed; nothing else", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM", {
			claimedAt: 1,
			name: "Kofi",
			note: "Happy birthday, Ama",
		});

		const res = await lookup(giver, "K7QX-29PM");

		expect(res.status).toBe(200);
		expect(await res.json()).toStrictEqual({
			claimable: true,
			credits: 240,
			kind: "credits",
			name: "Kofi",
			note: "Happy birthday, Ama",
		});
	});
});

describe("a code that finds no gift (#1037)", () => {
	it("answers an unknown code exactly as a malformed or empty one", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");

		const answers: { body: unknown; status: number }[] = [];
		for (const code of ["K7QX-29PN", "not a code", "K7QX-29PM-K7QX", ""]) {
			const res = await lookup(giver, code);
			answers.push({ body: await res.json(), status: res.status });
		}
		for (const body of ["not json", "{}", '{"code":7}']) {
			const res = await post(giver, body);
			answers.push({ body: await res.json(), status: res.status });
		}
		expect(answers).toEqual(
			Array.from({ length: 7 }, () => ({ body: NOT_FOUND, status: 404 }))
		);
	});
});

describe("a gift that can't be claimed any more (#1037)", () => {
	it("says so after a claim, a cancellation or a refund", async () => {
		const giver = await aGiver();
		for (const [code, status] of [
			["CCCC-CCCC", "claimed"],
			["DDDD-DDDD", "cancelled"],
			["EEEE-EEEE", "refunded"],
		] as const) {
			await setStatus(giver, await aGift(giver, code), status);

			const res = await lookup(giver, code);

			expect(res.status).toBe(200);
			expect(await res.json()).toStrictEqual({
				claimable: false,
				credits: 240,
				kind: "credits",
			});
		}
	});

	it("says so while a month of Xolace+ is held for the claimer it is starting for", async () => {
		const giver = await aGiver();
		await aGift(giver, "FFFF-FFFF", {
			// Whose it is doesn't matter here, only that it is someone's.
			claimerProfileId: giver.profileId,
			credits: undefined,
			kind: "plus_month",
			plusGrant: {
				attempts: 1,
				endsAt: Date.now() + 24 * HOUR_MS,
				nextTryAt: Date.now(),
				state: "trying",
			},
		});

		const res = await lookup(giver, "FFFF-FFFF");

		expect(await res.json()).toStrictEqual({
			claimable: false,
			kind: "plus_month",
		});
	});
});

describe("a giver's account deletion (#1037)", () => {
	it("leaves the gift on its page without the name and note", async () => {
		vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM", { name: "Kofi", note: "For you" });

		await giver.root.run((ctx) =>
			ctx.db.patch("users", giver.userId, { accountStatus: "purging" })
		);
		await giver.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: giver.userId,
		});

		const res = await lookup(giver, "K7QX-29PM");
		expect(await res.json()).toStrictEqual({
			claimable: true,
			credits: 240,
			kind: "credits",
		});
	});
});

describe("only the website can look a gift up (#1037)", () => {
	it("refuses a call without the shared secret, and counts none of them", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");
		const body = JSON.stringify({ code: "K7QX-29PM" });

		const unauthorized: Record<string, string>[] = [
			{},
			{ "X-Visitor-Ip": VISITOR },
			{ Authorization: "Bearer wrong", "X-Visitor-Ip": VISITOR },
			{ Authorization: SECRET, "X-Visitor-Ip": VISITOR },
		];
		for (const headers of unauthorized) {
			for (let i = 0; i < VISITOR_CAPACITY + 1; i += 1) {
				expect((await post(giver, body, headers)).status).toBe(401);
			}
		}
		// None of those spent the visitor's looks.
		for (let i = 0; i < VISITOR_CAPACITY; i += 1) {
			expect((await lookup(giver, "K7QX-29PM")).status).toBe(200);
		}
	});

	it("refuses every call while this deployment has no secret set", async () => {
		vi.stubEnv("GIFT_LOOKUP_SECRET", "");
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");

		expect((await lookup(giver, "K7QX-29PM")).status).toBe(401);
		expect((await post(giver, "{}", { Authorization: "Bearer " })).status).toBe(
			401
		);
	});
});

/** `giftLookupVisitor`'s capacity: each visitor's own bucket. */
const VISITOR_CAPACITY = 10;
/** `giftLookup`'s capacity: the backstop every visitor shares. */
const SHARED_CAPACITY = 300;

describe("lookups are limited, so codes can't be enumerated (#1037)", () => {
	const LIMITED = { error: "rate_limited" };

	it("refuses a visitor's guesses past their own budget, not anyone else's, until it refills", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");

		// Well-formed or not, every wrong guess counts: half are real-looking
		// codes ("MMMM-MM22", "MMMM-MM23"…), half aren't codes at all.
		for (let i = 0; i < VISITOR_CAPACITY; i += 1) {
			const guess =
				i % 2 ? `guess ${i}` : `MMMM-MM${pair(GIFT_CODE_ALPHABET, i)}`;
			expect((await lookup(giver, guess)).status).toBe(404);
		}
		const res = await lookup(giver, "K7QX-29PM");
		expect(res.status).toBe(429);
		expect(await res.json()).toEqual(LIMITED);

		// Someone else opening the gift is still answered.
		expect((await lookup(giver, "K7QX-29PM", "198.51.100.2")).status).toBe(200);
		vi.setSystemTime(Date.now() + HOUR_MS);
		expect((await lookup(giver, "K7QX-29PM")).status).toBe(200);
	});

	it("counts an IPv6 visitor's whole /64 as one visitor, however it's written", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");

		// One home network hands out any address in its /64.
		for (let i = 0; i < VISITOR_CAPACITY; i += 1) {
			const address =
				i % 2 ? `2001:db8:1:2::${i + 1}` : `2001:0DB8:0001:0002:${i}:0:0:1`;
			expect((await lookup(giver, "MMMM-MMMM", address)).status).toBe(404);
		}
		expect(
			(await lookup(giver, "K7QX-29PM", "2001:db8:1:2:ffff::9")).status
		).toBe(429);
		// The next /64 is someone else.
		expect((await lookup(giver, "K7QX-29PM", "2001:db8:1:3::1")).status).toBe(
			200
		);
	});

	it("keeps IPv4 visitors apart when the website sends them IPv4-mapped, in hex or dotted, or with a port", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");

		// 203.0.113.7, written three ways, is one visitor.
		const same = ["::ffff:cb00:7107", "::ffff:203.0.113.7", "203.0.113.7:5678"];
		for (let i = 0; i < VISITOR_CAPACITY; i += 1) {
			const address = same[i % same.length] ?? "";
			expect((await lookup(giver, "MMMM-MMMM", address)).status).toBe(404);
		}
		expect((await lookup(giver, "K7QX-29PM", "203.0.113.7")).status).toBe(429);
		// 198.51.100.2 in hex is someone else, not the same "0:0:0:0::/64".
		expect((await lookup(giver, "K7QX-29PM", "::ffff:c633:6402")).status).toBe(
			200
		);
	});

	it("refuses everyone once guesses from many visitors spent the shared backstop, then refills", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");

		for (let i = 0; i < SHARED_CAPACITY; i += 1) {
			const visitor = `10.0.${Math.floor(i / VISITOR_CAPACITY)}.1`;
			const guess = `MMMM-MM${pair(GIFT_CODE_ALPHABET, i)}`;
			expect((await lookup(giver, guess, visitor)).status).toBe(404);
		}
		const res = await lookup(giver, "K7QX-29PM", "198.51.100.2");
		expect(res.status).toBe(429);
		expect(await res.json()).toEqual(LIMITED);

		vi.setSystemTime(Date.now() + HOUR_MS);
		expect((await lookup(giver, "K7QX-29PM", "198.51.100.2")).status).toBe(200);
	});
});
