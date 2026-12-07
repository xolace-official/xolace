// @vitest-environment edge-runtime
/**
 * The public gift lookup (`GET /gifts/lookup?code=`, #1037), read by
 * xolaceinc.com's gift page with no one signed in. Failure modes: an id, the
 * transaction, the product or a timestamp leaks; an unknown code answers
 * differently from a malformed one; a claimed, cancelled or refunded gift
 * reads as claimable; a deleted giver's name and note outlive them; lookups
 * aren't limited, so codes can be enumerated.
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

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 7, 12));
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
const post = (giver: SeededUser, body: string) =>
	giver.root.fetch("/gifts/lookup", {
		body,
		headers: { "Content-Type": "application/json" },
		method: "POST",
	});
const lookup = (giver: SeededUser, code: string) =>
	post(giver, JSON.stringify({ code }));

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

		const answers = [];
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

	it("finds a code typed in lower case, with spaces and no dash", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");

		const res = await lookup(giver, " k7qx 29pm ");

		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ claimable: true });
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

describe("lookups are limited, so codes can't be enumerated (#1037)", () => {
	const LIMITED = { error: "rate_limited" };
	/** `giftLookup`'s capacity: one shared bucket, refilled over the hour. */
	const SHARED_CAPACITY = 100;

	it("refuses every code once the shared budget is spent on guesses, then answers again as it refills", async () => {
		const giver = await aGiver();
		await aGift(giver, "K7QX-29PM");

		// Well-formed or not, every wrong guess counts: half are real-looking
		// codes ("MMMM-MM22", "MMMM-MM23"…), half aren't codes at all.
		for (let i = 0; i < SHARED_CAPACITY; i += 1) {
			const guess =
				i % 2 ? `guess ${i}` : `MMMM-MM${pair(GIFT_CODE_ALPHABET, i)}`;
			expect((await lookup(giver, guess)).status).toBe(404);
		}
		const res = await lookup(giver, "K7QX-29PM");
		expect(res.status).toBe(429);
		expect(await res.json()).toEqual(LIMITED);

		vi.setSystemTime(Date.now() + HOUR_MS);
		expect((await lookup(giver, "K7QX-29PM")).status).toBe(200);
	});
});
