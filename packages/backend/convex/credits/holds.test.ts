// @vitest-environment edge-runtime
/**
 * A fixed-price hold for a spend that isn't talk (#996), so a piece can
 * hold credits the way talk does. Failure modes: it takes purchased credits
 * while allotted ones are left; completing it charges anything but the
 * price, or the wrong bucket first; releasing it keeps some back; holding
 * the same thing twice sets credits aside twice; it and a talk's hold don't
 * add up against the one balance, so together they spend credits that
 * aren't there; its ledger movements carry talk's key or reason.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import {
	applyPlusChange,
	completeHold,
	grantGoodwill,
	holdFixed,
	ledgerHistory,
	refill,
	releaseHold,
} from "./credits";

const ALREADY_HELD = /already held/;
const TALK_TIME_USED = /talk_time_used/;

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
const plus = vi.hoisted(() => ({ on: false }));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const OCT_31_LATE = Date.UTC(2026, 9, 31, 23, 59);
const NOV_1 = Date.UTC(2026, 10, 1, 0, 1);
beforeEach(() => {
	plus.on = false;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(MID_OCT);
});

afterEach(() => {
	vi.useRealTimers();
});

const credits = async (user: SeededUser) => {
	const { allotted, purchased, total } = await user.t.query(
		api.credits.balance.mine,
		{ now: Date.now() }
	);
	return { allotted, purchased, total };
};

/** Gives the user `amount` purchased credits, as staff goodwill. */
const givePurchased = (user: SeededUser, amount: number) =>
	user.root.run((ctx) =>
		grantGoodwill(ctx, {
			credits: amount,
			grantId: crypto.randomUUID(),
			profileId: user.profileId,
		})
	);

/** Holds `amount` credits for a piece, refilling first as a caller must. */
const holdPiece = (user: SeededUser, subject: string, amount: number) =>
	user.root.run(async (ctx) => {
		await refill(ctx, user.profileId, Date.now());
		return await holdFixed(ctx, {
			amount,
			kind: "piece",
			now: Date.now(),
			profileId: user.profileId,
			subject,
		});
	});

/** Reads a piece's open hold back, to complete or release it. */
const openHold = async (ctx: QueryCtx, holdId: Id<"credit_holds">) => {
	const row = await ctx.db.get("credit_holds", holdId);
	if (!row) {
		throw new Error("no hold");
	}
	return row;
};

/** Completes a piece's hold: charged its whole price. */
const completePiece = (user: SeededUser, holdId: Id<"credit_holds">) =>
	user.root.run(async (ctx) =>
		completeHold(ctx, await openHold(ctx, holdId), Date.now())
	);

/** Releases a piece's hold: every credit given back. */
const releasePiece = (user: SeededUser, holdId: Id<"credit_holds">) =>
	user.root.run(async (ctx) =>
		releaseHold(ctx, await openHold(ctx, holdId), Date.now())
	);

describe("a fixed-price hold (#996)", () => {
	it("takes allotted credits first, then purchased, and completes for exactly its price", async () => {
		const user = await asNewUser();
		await givePurchased(user, 500);

		const holdId = await holdPiece(user, "piece_a", 400); // 300 allotted + 100 purchased
		expect(await credits(user)).toEqual({
			allotted: 0,
			purchased: 400,
			total: 400,
		});

		await completePiece(user, holdId);
		expect(await credits(user)).toEqual({
			allotted: 0,
			purchased: 400,
			total: 400,
		});
	});

	it("released, gives every credit back to the bucket it came from", async () => {
		const user = await asNewUser();
		await givePurchased(user, 500);

		const holdId = await holdPiece(user, "piece_a", 400);
		await releasePiece(user, holdId);
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 500,
			total: 800,
		});
	});

	it("holding the same piece again sets nothing more aside, and returns the same hold", async () => {
		const user = await asNewUser();

		const first = await holdPiece(user, "piece_a", 100);
		const again = await holdPiece(user, "piece_a", 100);
		expect(again).toBe(first);
		expect((await credits(user)).total).toBe(200);
	});

	it.each([
		["completed", completePiece],
		["released", releasePiece],
	] as const)(
		"refuses to hold a piece again once its hold was %s",
		async (_, finish) => {
			const user = await asNewUser();
			await finish(user, await holdPiece(user, "piece_a", 100));
			const before = await credits(user);

			await expect(holdPiece(user, "piece_a", 100)).rejects.toThrow(
				ALREADY_HELD
			);
			expect(await credits(user)).toEqual(before);
		}
	);
});

describe("a fixed-price hold across a month's end (#996)", () => {
	it("released in the new month, its allotted part lapses and its purchased part comes back", async () => {
		vi.setSystemTime(OCT_31_LATE);
		const user = await asNewUser();
		await givePurchased(user, 500);
		const holdId = await holdPiece(user, "piece_a", 400); // 300 allotted + 100 purchased

		vi.setSystemTime(NOV_1);
		await releasePiece(user, holdId);
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 500,
			total: 800,
		});
	});

	it("completed in the new month, it charges its price and leaves November's allotment whole", async () => {
		vi.setSystemTime(OCT_31_LATE);
		const user = await asNewUser();
		await givePurchased(user, 500);
		const holdId = await holdPiece(user, "piece_a", 400);

		vi.setSystemTime(NOV_1);
		await completePiece(user, holdId);
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 400,
			total: 700,
		});
	});
});

describe("holds of every kind add up against the one balance (#996)", () => {
	it("a talk can't hold what a piece already holds", async () => {
		const user = await asNewUser();
		await holdPiece(user, "piece_a", 200); // 100 of the 300 left: under talk's 2-minute minimum

		await expect(
			user.t.mutation(internal.talk.session.start, {
				secret: crypto.randomUUID(),
				startedAt: Date.now(),
			})
		).rejects.toThrow(TALK_TIME_USED);
	});

	it("Plus starting counts a piece's allotted hold toward the Plus allotment", async () => {
		const user = await asNewUser();
		await holdPiece(user, "piece_a", 300); // all 300 allotted

		plus.on = true;
		await user.root.run((ctx) =>
			applyPlusChange(ctx, user.profileId, "started", Date.now())
		);
		// 1800 less the 300 the piece holds; released, it brings the rest.
		expect((await credits(user)).allotted).toBe(1500);
	});
});

describe("a fixed-price hold's ledger movements follow its kind (#996)", () => {
	it("are keyed by the piece, with the piece's reason, in both buckets", async () => {
		const user = await asNewUser();
		await givePurchased(user, 500);
		const holdId = await holdPiece(user, "piece_a", 400);
		await completePiece(user, holdId);

		const { movements } = await user.root.run((ctx) =>
			ledgerHistory(ctx, user.profileId, 20)
		);
		const piece = movements
			.filter((m) => m.key.startsWith("piece:"))
			.map(({ credits: c, key, pending, reason }) => ({
				credits: c,
				key,
				pending,
				reason,
			}));
		expect(piece).toEqual(
			expect.arrayContaining([
				{
					credits: -300,
					key: "piece:piece_a:reserve",
					pending: false,
					reason: "piece",
				},
				{
					credits: -100,
					key: "piece:piece_a:reserve",
					pending: false,
					reason: "piece",
				},
			])
		);
		expect(piece.every((m) => m.reason === "piece")).toBe(true);
		expect(movements.some((m) => m.reason === "talk")).toBe(false);
	});

	it("give back what a short piece didn't use for the piece's reason, not talk's", async () => {
		const user = await asNewUser();
		const holdId = await holdPiece(user, "piece_a", 300);
		const used = 200;
		await user.root.run(async (ctx) =>
			completeHold(ctx, await openHold(ctx, holdId), Date.now(), used)
		);

		const { movements } = await user.root.run((ctx) =>
			ledgerHistory(ctx, user.profileId, 20)
		);
		expect(
			movements
				.filter((m) => m.key === "piece:piece_a:refund")
				.map(({ credits: c, reason }) => ({ credits: c, reason }))
		).toEqual([{ credits: 100, reason: "piece came back short" }]);
		expect(movements.some((m) => m.reason === "unused talk time")).toBe(false);
	});

	it("read as pending while the hold is open", async () => {
		const user = await asNewUser();
		await holdPiece(user, "piece_a", 100);

		const { movements } = await user.root.run((ctx) =>
			ledgerHistory(ctx, user.profileId, 20)
		);
		expect(
			movements.find((m) => m.key === "piece:piece_a:reserve")?.pending
		).toBe(true);
	});
});
