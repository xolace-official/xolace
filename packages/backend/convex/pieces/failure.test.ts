// @vitest-environment edge-runtime
/**
 * When a piece fails, the maker loses nothing (#998): through
 * `pieces.make.generate`, the scheduled making, the sweep and
 * `pieces.pieces.{thread,dismiss}`, with ElevenLabs faked at `fetch` and R2
 * faked in memory. Failure modes: a failure keeps any credits, or leaves
 * audio behind; a failure isn't told apart by kind; a stuck piece keeps its
 * hold forever; the sweep takes a fresh piece, or gives back a share; a
 * late settle after the sweep charges the maker; a failed card is lost
 * before the maker sees it, lingers past 7 days, or shows in "Your pieces";
 * someone else can dismiss a maker's card; a repeated tap holds twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { cancelWelcome } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { yourPieces } from "../test/pieces.helpers";

const r2State = vi.hoisted(() => ({
	bucket: new Map<string, Uint8Array>(),
	/** When set, `store` writes the bytes, then throws: a partial upload. */
	storeFails: false,
}));
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: async (_ctx: unknown, key: string) => {
			r2State.bucket.delete(key);
		},
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: async (
			_ctx: unknown,
			bytes: Uint8Array,
			opts: { key: string; type: string }
		) => {
			r2State.bucket.set(opts.key, new Uint8Array(bytes));
			if (r2State.storeFails) {
				throw new Error("R2 put failed");
			}
			return opts.key;
		},
	},
}));
// The words check passes: what it turns away is ./words.test.ts's (#999).
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async () => ({ kind: "pass" }),
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => false));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
/** A free user's monthly allotment. */
const FREE = 300;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

beforeEach(() => {
	r2State.bucket.clear();
	r2State.storeFails = false;
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response("upstream down", { status: 500 }))
	);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

async function maker(n = 1, root?: SeededUser["root"]) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	return user;
}

const total = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).total;

const generate = (user: SeededUser, requestId: string = crypto.randomUUID()) =>
	user.t.action(api.pieces.make.generate, {
		description: "soft rain on a window, slow piano",
		lengthS: 60,
		price: 100,
		requestId,
	});

/** Runs the making that's due now, and nothing scheduled later (the expiry). */
async function makeNow(user: SeededUser) {
	vi.advanceTimersByTime(0);
	await user.root.finishInProgressScheduledFunctions();
}

const thread = (user: SeededUser) => user.t.query(api.pieces.pieces.thread, {});

const failureOf = (user: SeededUser, pieceId: Id<"pieces">) =>
	user.root.run(
		async (ctx) => (await ctx.db.get("pieces", pieceId))?.failure ?? null
	);

describe("a piece that fails (#998)", () => {
	it("keeps a failed card in the thread with the words and the credits given back", async () => {
		const user = await maker();
		await generate(user);
		await makeNow(user);

		expect(await thread(user)).toEqual([
			expect.objectContaining({
				description: "soft rain on a window, slow piano",
				lengthS: 60,
				released: 100,
				state: "failed",
			}),
		]);
		expect(await total(user)).toBe(FREE);
		expect(await yourPieces(user)).toEqual([]);
		const activity = await user.t.query(api.credits.activity.mine, {});
		expect(activity.map((e) => e.kind)).toEqual(["refill"]);
	});

	it("records an ElevenLabs error as a provider failure", async () => {
		const user = await maker();
		const started = await generate(user);
		await makeNow(user);
		expect(started.outcome).toBe("started");
		if (started.outcome !== "started") {
			return;
		}
		expect(await failureOf(user, started.pieceId)).toBe("provider");
	});

	it("records a request past its deadline as a timeout", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new DOMException("The operation timed out.", "TimeoutError");
			})
		);
		const user = await maker();
		const started = await generate(user);
		await makeNow(user);
		if (started.outcome !== "started") {
			throw new Error("expected a started piece");
		}
		expect(await failureOf(user, started.pieceId)).toBe("timeout");
		expect(await total(user)).toBe(FREE);
	});

	it("records audio that never reached storage, and deletes what got there", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		r2State.storeFails = true;
		const user = await maker();
		const started = await generate(user);
		vi.advanceTimersByTime(0);
		// The fake provider answers after its delay.
		await vi.runOnlyPendingTimersAsync();
		await user.root.finishInProgressScheduledFunctions();
		if (started.outcome !== "started") {
			throw new Error("expected a started piece");
		}
		expect(await failureOf(user, started.pieceId)).toBe("storage");
		expect(r2State.bucket.size).toBe(0);
		expect(await total(user)).toBe(FREE);
	});
});

describe("a failed card (#998)", () => {
	it("goes by itself 7 days after the piece failed", async () => {
		const user = await maker();
		await generate(user);
		await makeNow(user);

		vi.advanceTimersByTime(7 * DAY - MINUTE);
		await user.root.finishInProgressScheduledFunctions();
		expect(await thread(user)).toHaveLength(1);

		vi.advanceTimersByTime(MINUTE);
		await user.root.finishInProgressScheduledFunctions();
		expect(await thread(user)).toEqual([]);
		expect(await total(user)).toBe(FREE);
	});

	it("fails a piece once: a second failure gives nothing back twice", async () => {
		const user = await maker();
		const started = await generate(user);
		await makeNow(user);
		if (started.outcome !== "started") {
			throw new Error("expected a started piece");
		}
		await user.root.mutation(internal.pieces.making.fail, {
			kind: "swept",
			pieceId: started.pieceId,
		});
		expect(await total(user)).toBe(FREE);
		expect(await failureOf(user, started.pieceId)).toBe("provider");
	});

	it("never fails a piece that is ready: it stays charged and playable", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		const user = await maker();
		const started = await generate(user);
		vi.advanceTimersByTime(0);
		await vi.runOnlyPendingTimersAsync();
		await user.root.finishInProgressScheduledFunctions();
		if (started.outcome !== "started") {
			throw new Error("expected a started piece");
		}
		await user.root.mutation(internal.pieces.making.fail, {
			kind: "swept",
			pieceId: started.pieceId,
		});
		expect(await thread(user)).toEqual([
			expect.objectContaining({ state: "ready" }),
		]);
		expect(await total(user)).toBe(FREE - 100);
		expect(r2State.bucket.size).toBe(1);
	});
});

/**
 * Generates a piece whose making never runs: the action died, or, for a
 * piece still `waiting`, the queue never reached it (#1002).
 */
async function stuck(user: SeededUser, state: "waiting" | "making") {
	const started = await generate(user);
	if (started.outcome !== "started") {
		throw new Error("expected a started piece");
	}
	await user.root.run(async (ctx) => {
		for (const job of await ctx.db.system
			.query("_scheduled_functions")
			.collect()) {
			if (job.name.includes("pieces/making")) {
				await ctx.scheduler.cancel(job._id);
			}
		}
		if (state === "waiting") {
			await ctx.db.patch("pieces", started.pieceId, {
				makingAt: undefined,
				state: "waiting",
			});
		}
	});
	return started.pieceId;
}

const sweep = (user: SeededUser) =>
	user.root.mutation(internal.pieces.failure.sweep, {});

describe("the sweep for stuck pieces (#998)", () => {
	it("releases the whole hold of a piece stuck waiting or making past its deadline", async () => {
		const user = await maker();
		const waiting = await stuck(user, "waiting");
		expect(await total(user)).toBe(FREE - 100);

		// An hour in the queue (#1002).
		vi.advanceTimersByTime(61 * MINUTE);
		await sweep(user);

		expect(await failureOf(user, waiting)).toBe("swept");
		expect(await total(user)).toBe(FREE);
		expect(await thread(user)).toEqual([
			expect.objectContaining({ released: 100, state: "failed" }),
		]);

		const making = await stuck(user, "making");
		vi.advanceTimersByTime(7 * MINUTE);
		await sweep(user);
		expect(await failureOf(user, making)).toBe("swept");
		expect(await total(user)).toBe(FREE);
		const activity = await user.t.query(api.credits.activity.mine, {});
		expect(activity.map((e) => e.kind)).toEqual(["refill"]);
	});

	it("counts the deadline from when the making began, however late that was", async () => {
		const user = await maker();
		const pieceId = await stuck(user, "making");
		// The scheduler got to it 5 minutes late: ElevenLabs is asked from now.
		vi.advanceTimersByTime(5 * MINUTE);
		await user.root.mutation(internal.pieces.making.begin, { pieceId });

		vi.advanceTimersByTime(5 * MINUTE);
		await sweep(user);
		expect(await failureOf(user, pieceId)).toBeNull();

		vi.advanceTimersByTime(2 * MINUTE);
		await sweep(user);
		expect(await failureOf(user, pieceId)).toBe("swept");
	});

	it("leaves an old hold alone while its piece, started late, is still inside its deadline", async () => {
		const user = await maker();
		const pieceId = await stuck(user, "waiting");
		// 59 minutes in the queue, then 5 before its making began.
		vi.advanceTimersByTime(59 * MINUTE);
		await user.root.run(async (ctx) => {
			await ctx.db.patch("pieces", pieceId, {
				makingAt: Date.now(),
				state: "making",
			});
		});
		vi.advanceTimersByTime(5 * MINUTE);
		await user.root.mutation(internal.pieces.making.begin, { pieceId });

		// The hold is 67 minutes old; ElevenLabs was asked 3 minutes ago.
		vi.advanceTimersByTime(3 * MINUTE);
		await sweep(user);
		expect(await failureOf(user, pieceId)).toBeNull();
		expect(await total(user)).toBe(FREE - 100);

		vi.advanceTimersByTime(4 * MINUTE);
		await sweep(user);
		expect(await failureOf(user, pieceId)).toBe("swept");
		expect(await total(user)).toBe(FREE);
	});

	it("leaves a piece alone while it is still inside its deadline", async () => {
		const user = await maker();
		const pieceId = await stuck(user, "making");
		vi.advanceTimersByTime(5 * MINUTE);
		await sweep(user);
		expect(await failureOf(user, pieceId)).toBeNull();
		expect(await thread(user)).toEqual([
			expect.objectContaining({ state: "making" }),
		]);
		expect(await total(user)).toBe(FREE - 100);
	});

	it("gives back a hold whose piece is gone", async () => {
		const user = await maker();
		const pieceId = await stuck(user, "waiting");
		await user.root.run(async (ctx) => {
			await ctx.db.delete("pieces", pieceId);
		});
		// Longer than any piece waits and makes (#1002).
		vi.advanceTimersByTime(67 * MINUTE);
		await sweep(user);
		expect(await total(user)).toBe(FREE);
	});

	it("charges nothing for a piece that settles after the sweep, and deletes its audio", async () => {
		const user = await maker();
		const pieceId = await stuck(user, "making");
		vi.advanceTimersByTime(7 * MINUTE);
		await sweep(user);

		const audioKey = `piece/${pieceId}/audio.mp3`;
		r2State.bucket.set(audioKey, new Uint8Array(8));
		await user.root.mutation(internal.pieces.making.settle, {
			audioKey,
			c2pa: false,
			durationMs: 60_000,
			modelId: "music_v2_5",
			pieceId,
			sha256: "0".repeat(64),
		});

		expect(await total(user)).toBe(FREE);
		expect(r2State.bucket.size).toBe(0);
		expect(await thread(user)).toEqual([
			expect.objectContaining({ state: "failed" }),
		]);
	});
});

const dismiss = (user: SeededUser, pieceId: Id<"pieces">) =>
	user.t.mutation(api.pieces.pieces.dismiss, { pieceId });

describe("clearing a failed card (#998)", () => {
	it("deletes the maker's failed piece on ✕ or 'Use these words', and nothing else", async () => {
		const user = await maker();
		const started = await generate(user);
		await makeNow(user);
		if (started.outcome !== "started") {
			throw new Error("expected a started piece");
		}

		await dismiss(user, started.pieceId);
		expect(await thread(user)).toEqual([]);
		expect(await total(user)).toBe(FREE);
		// Again, and after its expiry would have run: nothing more happens.
		await dismiss(user, started.pieceId);
		vi.advanceTimersByTime(7 * DAY);
		await user.root.finishInProgressScheduledFunctions();
		expect(await total(user)).toBe(FREE);
	});

	it("never lets anyone else clear a maker's card", async () => {
		const user = await maker();
		const other = await maker(2, user.root);
		const started = await generate(user);
		await makeNow(user);
		if (started.outcome !== "started") {
			throw new Error("expected a started piece");
		}
		await dismiss(other, started.pieceId);
		expect(await thread(user)).toHaveLength(1);
	});

	it("never clears a piece that isn't failed", async () => {
		const user = await maker();
		const pieceId = await stuck(user, "making");
		await dismiss(user, pieceId);
		expect(await thread(user)).toEqual([
			expect.objectContaining({ state: "making" }),
		]);
	});
});

describe("one tap, one hold (#998)", () => {
	it("returns the failed piece for a tap sent again, holding nothing more", async () => {
		const user = await maker();
		const requestId = crypto.randomUUID();
		const first = await generate(user, requestId);
		await makeNow(user);
		const again = await generate(user, requestId);
		expect(again).toEqual(first);
		expect(await total(user)).toBe(FREE);
		expect(await thread(user)).toHaveLength(1);
	});
});

describe("the fake music provider fails on request (#998)", () => {
	it("fails a piece whose words carry fake:fail, so dev and E2E can see a failed card", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		const user = await maker();
		await user.t.action(api.pieces.make.generate, {
			description: "soft rain fake:fail",
			lengthS: 60,
			price: 100,
			requestId: crypto.randomUUID(),
		});
		vi.advanceTimersByTime(0);
		await vi.runOnlyPendingTimersAsync();
		await user.root.finishInProgressScheduledFunctions();
		expect(await thread(user)).toEqual([
			expect.objectContaining({ released: 100, state: "failed" }),
		]);
		expect(await total(user)).toBe(FREE);
	});
});
