// @vitest-environment edge-runtime
/**
 * How many pieces a maker can make, and when (#1002), through
 * `pieces.make.generate`, the scheduled making and the sweep, with the fake
 * music provider standing in for ElevenLabs. Failure modes: an 11th piece
 * starts in a local day; a failed or refused piece uses up a slot; the day
 * turns at UTC midnight instead of the maker's; word checks run without end;
 * more pieces make at once than ElevenLabs has slots, or out of turn; a
 * queued piece is swept as stuck; a piece's hold and a talk's both spend
 * the same credits.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { cancelWelcome } from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: async () => {},
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: async (_ctx: unknown, _bytes: Uint8Array, opts: { key: string }) =>
			opts.key,
	},
}));
const check = vi.hoisted(() => ({
	calls: 0,
	/** Runs while the words are being checked, between gate and hold. */
	during: null as null | (() => Promise<unknown>),
	kind: "pass" as "pass" | "content",
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async () => {
		check.calls += 1;
		await check.during?.();
		return { kind: check.kind };
	},
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../revenuecat", () => revenuecatMock(() => false));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

// Wednesday 2026-10-21, noon UTC.
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const HOUR = 60 * 60 * 1000;

beforeEach(() => {
	check.calls = 0;
	check.during = null;
	check.kind = "pass";
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("PIECES_FAKE_MUSIC", "1");
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** A backend with the rate limiter mounted, for the words checks. */
function backend() {
	const root = asUnauthed();
	root.registerComponent("rateLimiter", rateLimiterSchema, rateLimiterModules);
	return root;
}

/** A maker with `credits` purchased credits beside the free 300. */
async function maker(credits = 0, n = 1, root = backend()) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	// Signing up schedules work days out; run it now, then start the day.
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	vi.setSystemTime(MID_OCT);
	if (credits > 0) {
		// Imported late: ../revenuecat's mock must be in place first.
		const { grantGoodwill } = await import("../credits/credits");
		await user.root.run((ctx) =>
			grantGoodwill(ctx, {
				credits,
				grantId: crypto.randomUUID(),
				profileId: user.profileId,
			})
		);
	}
	return user;
}

const setTimezone = (user: SeededUser, timezone: string) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!prefs) {
			throw new Error("getOrCreate made no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			notifications: { ...prefs.notifications, timezone },
		});
	});

const generate = (
	user: SeededUser,
	words = "soft rain on a window, slow piano"
) =>
	user.t.action(api.pieces.make.generate, {
		description: words,
		lengthS: 30,
		price: 50,
		requestId: crypto.randomUUID(),
	});

const SECOND = 1000;

const thread = (user: SeededUser) => user.t.query(api.pieces.pieces.thread, {});

/** Whether any of the maker's pieces is waiting or being made. */
const isMaking = async (user: SeededUser) =>
	(await thread(user)).some(
		(p) => p.state === "waiting" || p.state === "making"
	);

/**
 * Lets the pieces under way be made, a second of the fake provider's 6 at a
 * time, and nothing scheduled later: a failed piece's 7-day expiry would
 * carry the clock into another day. Polls in real time, since the first
 * making loads its modules for real.
 */
async function makeNow(user: SeededUser) {
	await vi.waitFor(
		async () => {
			await vi.advanceTimersByTimeAsync(SECOND);
			expect(await isMaking(user)).toBe(false);
		},
		{ interval: 5, timeout: 4000 }
	);
}

/** Makes `n` 30 s pieces one after another, each to the end. */
async function makeMany(user: SeededUser, n: number, words?: string) {
	for (let i = 0; i < n; i++) {
		expect((await generate(user, words)).outcome).toBe("started");
		await makeNow(user);
	}
}

describe("ten pieces a day (#1002)", () => {
	it("starts ten pieces in a day and turns the eleventh away, holding nothing", async () => {
		const user = await maker(500);
		await makeMany(user, 10);
		expect(await generate(user)).toEqual({ outcome: "limit" });
		expect(check.calls).toBe(10);
	});

	it("gives the slot back for a piece that failed or that ElevenLabs refused", async () => {
		const user = await maker(500);
		await makeMany(user, 9);
		await makeMany(user, 1, "slow piano fake:fail");
		await makeMany(user, 1, "slow piano fake:refuse");
		await makeMany(user, 1);
		expect(await generate(user)).toEqual({ outcome: "limit" });
	});

	it("keeps counting a piece the maker deleted, so deleting never frees a slot", async () => {
		const user = await maker(500);
		await makeMany(user, 10);
		const [newest] = await thread(user);
		await user.t.mutation(api.pieces.pieces.remove, { pieceId: newest._id });
		expect(await generate(user)).toEqual({ outcome: "limit" });
	});

	it("counts a deleted piece only on the day it was made", async () => {
		const user = await maker(500);
		await makeMany(user, 1);
		vi.setSystemTime(MID_OCT + 24 * HOUR);
		const [yesterdays] = await thread(user);
		await user.t.mutation(api.pieces.pieces.remove, {
			pieceId: yesterdays._id,
		});
		await makeMany(user, 10);
		expect(await generate(user)).toEqual({ outcome: "limit" });
	});

	it("starts one piece when two taps race for the tenth slot", async () => {
		const user = await maker(500);
		await makeMany(user, 9);
		const outcomes = await Promise.allSettled([generate(user), generate(user)]);
		const settled = outcomes.map((o) =>
			o.status === "fulfilled" ? o.value.outcome : "threw"
		);
		expect(settled.filter((o) => o === "started")).toHaveLength(1);
		await makeNow(user);
		expect(await generate(user)).toEqual({ outcome: "limit" });
	});

	it("counts the maker's own day, not UTC's", async () => {
		const user = await maker(500);
		await setTimezone(user, "America/Los_Angeles");
		// 06:00 UTC on the 21st is 23:00 on the 20th in Los Angeles.
		vi.setSystemTime(Date.UTC(2026, 9, 21, 6));
		await makeMany(user, 10);
		expect(await generate(user)).toEqual({ outcome: "limit" });

		// 07:30 UTC, still the 21st in UTC, is past midnight there.
		vi.setSystemTime(Date.UTC(2026, 9, 21, 7, 30));
		expect((await generate(user)).outcome).toBe("started");
	});
});

describe("thirty words checks a day (#1002)", () => {
	it("checks a maker's words thirty times a day, then turns them away unchecked", async () => {
		const user = await maker();
		check.kind = "content";
		for (let i = 0; i < 29; i++) {
			expect((await generate(user)).outcome).toBe("refused");
		}
		// Words that pass were checked too.
		check.kind = "pass";
		await makeMany(user, 1);
		check.kind = "content";
		expect(await generate(user)).toEqual({ outcome: "checksSpent" });
		expect(check.calls).toBe(30);
	});

	it("gives a maker their checks back at their own midnight", async () => {
		const user = await maker();
		await setTimezone(user, "Asia/Tokyo");
		check.kind = "content";
		for (let i = 0; i < 30; i++) {
			await generate(user);
		}
		expect(await generate(user)).toEqual({ outcome: "checksSpent" });
		// Noon UTC is 21:00 in Tokyo; 15:30 UTC is past midnight there.
		vi.setSystemTime(MID_OCT + 3.5 * HOUR);
		expect(await generate(user)).toEqual({ outcome: "refused" });
	});

	it("moves the reset to a maker's new midnight when they change timezone", async () => {
		const user = await maker();
		check.kind = "content";
		for (let i = 0; i < 30; i++) {
			await generate(user);
		}
		expect(await generate(user)).toEqual({ outcome: "checksSpent" });
		// 15:30 UTC, still the 21st in UTC, is the 22nd in Tokyo.
		await setTimezone(user, "Asia/Tokyo");
		vi.setSystemTime(MID_OCT + 3.5 * HOUR);
		expect(await generate(user)).toEqual({ outcome: "refused" });
	});
});

describe("the queue for ElevenLabs' slots (#1002)", () => {
	/** The state of the maker's newest piece. */
	const stateOf = async (user: SeededUser) => (await thread(user))[0]?.state;

	it("makes five pieces at once and starts the rest in the order they were asked for", async () => {
		const root = backend();
		const makers: SeededUser[] = [];
		for (let n = 1; n <= 7; n++) {
			makers.push(await maker(0, n, root));
		}
		const started: string[] = [];
		for (const user of makers) {
			const result = await generate(user);
			expect(result.outcome).toBe("started");
			started.push(result.outcome === "started" ? result.pieceId : "");
			vi.advanceTimersByTime(SECOND);
		}
		const states = await Promise.all(makers.map(stateOf));
		expect(states).toEqual([
			"making",
			"making",
			"making",
			"making",
			"making",
			"waiting",
			"waiting",
		]);

		// One slot frees: the sixth, asked first, starts; the seventh waits on.
		await root.mutation(internal.pieces.making.fail, {
			pieceId: started[0] as Id<"pieces">,
		});
		expect(await stateOf(makers[5] as SeededUser)).toBe("making");
		expect(await stateOf(makers[6] as SeededUser)).toBe("waiting");

		// Credits were held from the tap, queued or not.
		const balance = await (makers[6] as SeededUser).t.query(
			api.credits.balance.mine,
			{ now: Date.now() }
		);
		expect(balance.total).toBe(250);
	});

	it("starts a waiting piece once a piece is made, and makes it", async () => {
		const root = backend();
		const makers: SeededUser[] = [];
		for (let n = 1; n <= 6; n++) {
			makers.push(await maker(0, n, root));
		}
		for (const user of makers) {
			await generate(user);
		}
		const last = makers[5] as SeededUser;
		expect(await stateOf(last)).toBe("waiting");
		await makeNow(makers[0] as SeededUser);
		await makeNow(last);
		expect(await stateOf(last)).toBe("ready");
	});
});

describe("the sweep and the queue (#1002)", () => {
	const MINUTE = 60 * SECOND;
	const stateOf = async (user: SeededUser) => (await thread(user))[0]?.state;

	/** Cancels every making scheduled so far: those actions died. */
	const killMakings = (root: SeededUser["root"]) =>
		root.run(async (ctx) => {
			for (const job of await ctx.db.system
				.query("_scheduled_functions")
				.collect()) {
				if (job.name.includes("pieces/making")) {
					await ctx.scheduler.cancel(job._id);
				}
			}
		});

	it("fails a piece left waiting an hour, with its credits back, and starts nothing in its place", async () => {
		const root = backend();
		const makers: SeededUser[] = [];
		for (let n = 1; n <= 6; n++) {
			makers.push(await maker(0, n, root));
		}
		for (const user of makers) {
			await generate(user);
		}
		await killMakings(root);
		const queued = makers[5] as SeededUser;
		expect(await stateOf(queued)).toBe("waiting");

		// No sweep ran for an hour: the stuck five and the queued one all go.
		vi.advanceTimersByTime(61 * MINUTE);
		await root.mutation(internal.pieces.failure.sweep, {});
		const states = await Promise.all(makers.map(stateOf));
		expect(states).toEqual(Array.from({ length: 6 }, () => "failed"));
		const balance = await queued.t.query(api.credits.balance.mine, {
			now: Date.now(),
		});
		expect(balance.total).toBe(300);
	});

	it("counts a queued piece's deadline from when its making started, not from the tap", async () => {
		const root = backend();
		const makers: SeededUser[] = [];
		for (let n = 1; n <= 6; n++) {
			makers.push(await maker(0, n, root));
		}
		for (const user of makers) {
			await generate(user);
		}
		await killMakings(root);
		const queued = makers[5] as SeededUser;
		expect(await stateOf(queued)).toBe("waiting");

		// The five stuck pieces are swept; their slots go to the queued one.
		vi.advanceTimersByTime(16 * MINUTE);
		await root.mutation(internal.pieces.failure.sweep, {});
		expect(await stateOf(makers[0] as SeededUser)).toBe("failed");
		expect(await stateOf(queued)).toBe("making");
		await killMakings(root);

		// 30 minutes after the tap, 14 into its making: left alone.
		vi.advanceTimersByTime(14 * MINUTE);
		await root.mutation(internal.pieces.failure.sweep, {});
		expect(await stateOf(queued)).toBe("making");

		vi.advanceTimersByTime(2 * MINUTE);
		await root.mutation(internal.pieces.failure.sweep, {});
		expect(await stateOf(queued)).toBe("failed");
	});
});

describe("pieces and talk share the one balance (#1002)", () => {
	const startTalk = (user: SeededUser) =>
		user.t.mutation(internal.talk.session.start, {
			secret: crypto.randomUUID(),
			startedAt: Date.now(),
		});

	it("leaves a talk only what a piece doesn't hold", async () => {
		const user = await maker();
		const piece = await user.t.action(api.pieces.make.generate, {
			description: "soft rain on a window, slow piano",
			lengthS: 120,
			price: 200,
			requestId: crypto.randomUUID(),
		});
		expect(piece.outcome).toBe("started");
		// 100 of 300 left: under talk's minimum to start.
		await expect(startTalk(user)).rejects.toThrow(/talk_time_used/);
	});

	it("leaves a piece only what a talk doesn't hold, and holds nothing", async () => {
		const user = await maker();
		await startTalk(user);
		expect(await generate(user)).toEqual({
			outcome: "short",
			price: 50,
			total: 0,
		});
		expect(check.calls).toBe(0);
	});

	it("turns a piece away, holding nothing, when a talk takes the credits while its words are checked", async () => {
		const user = await maker();
		check.during = () => startTalk(user);
		expect(await generate(user)).toEqual({
			outcome: "short",
			price: 50,
			total: 0,
		});
		expect(await thread(user)).toEqual([]);
	});
});
