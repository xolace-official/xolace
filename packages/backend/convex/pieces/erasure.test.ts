// @vitest-environment edge-runtime
/**
 * Nothing of a maker's survives a data wipe or account deletion (#1008),
 * through `jobs.dataWipe.wipe`, `jobs.accountDeletion.purgeUser`,
 * `users.requestDataWipe`, `pieces.erasure.erasedAt` and retention's
 * `jobs.dataRetention.enforce`, with ElevenLabs faked at `fetch` and R2 in
 * memory. Failure modes: a piece row or its audio outlives a wipe or
 * deletion; someone else's piece goes with it; a piece still waiting or
 * being made keeps its credits held, or keeps the month's minutes; a making
 * job that finishes after the wipe writes the piece back or leaves its
 * audio; more pieces than one pass takes are left behind; the app never
 * learns a wipe happened; retention deletes a piece.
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
import { drainPieces, PIECE_ERASE_BATCH } from "./erasure";
import { MAKING_SLOTS } from "./queue";

const bucket = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: (_ctx: unknown, key: string) => {
			bucket.delete(key);
			return Promise.resolve();
		},
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: (
			_ctx: unknown,
			bytes: Uint8Array,
			opts: { key: string; type: string }
		) => {
			bucket.set(opts.key, new Uint8Array(bytes));
			return Promise.resolve(opts.key);
		},
	},
}));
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
// Account deletion's push teardown: the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
/** A free user's monthly allotment. */
const FREE = 300;
const DESCRIPTION = "soft rain on a window, slow piano";

/** A detailed-compose response: JSON, then an MP3 as long as asked. */
function detailed(ms: number) {
	const boundary = "b0undary42";
	const enc = new TextEncoder();
	const json = {
		composition_plan: {
			negative_global_styles: [],
			positive_global_styles: [],
			sections: [],
		},
		song_metadata: {
			description: "",
			genres: [],
			is_explicit: false,
			languages: [],
			title: "Morning Glass",
		},
	};
	const head = enc.encode(
		`--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(json)}\r\n--${boundary}\r\nContent-Type: audio/mpeg\r\n\r\n`
	);
	const audio = new Uint8Array(ms * 24);
	const tail = enc.encode(`\r\n--${boundary}--\r\n`);
	const body = new Uint8Array(head.length + audio.length + tail.length);
	body.set(head, 0);
	body.set(audio, head.length);
	body.set(tail, head.length + audio.length);
	return new Response(body, {
		headers: { "content-type": `multipart/mixed; boundary=${boundary}` },
	});
}

beforeEach(() => {
	bucket.clear();
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	vi.stubGlobal(
		"fetch",
		vi.fn((url: string, init: RequestInit) => {
			if (url.includes("/v1/music/plan")) {
				return Promise.resolve(Response.json({ chunks: [] }));
			}
			const body = JSON.parse(String(init.body)) as {
				music_length_ms?: number;
			};
			return Promise.resolve(detailed(body.music_length_ms ?? 0));
		})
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

/** A piece asked for, its making scheduled but not run. */
async function started(user: SeededUser, lengthS = 60) {
	const result = await user.t.action(api.pieces.make.generate, {
		description: DESCRIPTION,
		lengthS,
		price: (lengthS / 60) * 100,
		requestId: crypto.randomUUID(),
	});
	if (result.outcome !== "started") {
		throw new Error(`expected a start, got ${result.outcome}`);
	}
	return result.pieceId;
}

const makeAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

/** A piece made and ready, its audio in R2. */
async function readyPiece(user: SeededUser) {
	const pieceId = await started(user);
	await makeAll(user);
	return pieceId;
}

const row = (user: SeededUser, pieceId: Id<"pieces">) =>
	user.root.run((ctx) => ctx.db.get("pieces", pieceId));

const piecesOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("pieces")
			.withIndex("by_emotionalProfileId_and_requestedAt", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const openHolds = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("credit_holds")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const SEEDED_BEFORE_MS = 1000;

/** Every making slot taken by someone else's pieces, so the next one waits. */
const fillSlots = (user: SeededUser) =>
	user.root.run(async (ctx) => {
		for (let i = 0; i < MAKING_SLOTS; i++) {
			await ctx.db.insert("pieces", {
				description: DESCRIPTION,
				emotionalProfileId: user.profileId,
				instrumental: true,
				lengthS: 60,
				makingAt: MID_OCT,
				modelId: "music_v2_5",
				origin: "make",
				price: 100,
				requestedAt: MID_OCT,
				requestId: `slot-${i}`,
				state: "making",
			});
		}
	});

/** Requested seconds held or charged this UTC month, for the ceiling. */
const monthSeconds = (user: SeededUser) =>
	user.root.run(
		async (ctx) =>
			(
				await ctx.db
					.query("piece_months")
					.withIndex("by_month", (q) => q.eq("month", "2026-10"))
					.unique()
			)?.seconds ?? 0
	);

/**
 * Ready pieces with audio, written straight in: past the daily cap, and
 * asked for before anything the test starts.
 */
async function seedReady(user: SeededUser, count: number) {
	await user.root.run(async (ctx) => {
		for (let i = 0; i < count; i++) {
			const pieceId = await ctx.db.insert("pieces", {
				description: DESCRIPTION,
				emotionalProfileId: user.profileId,
				instrumental: true,
				lengthS: 60,
				modelId: "music_v2_5",
				origin: "make",
				price: 100,
				readyAt: MID_OCT,
				requestedAt: MID_OCT - SEEDED_BEFORE_MS * (count - i),
				requestId: `seed-${i}`,
				state: "ready",
			});
			const audioKey = `piece/${pieceId}/audio.mp3`;
			await ctx.db.patch("pieces", pieceId, { audioKey });
			bucket.set(audioKey, new Uint8Array(8));
		}
	});
}

const wipe = async (user: SeededUser) => {
	await user.root.mutation(internal.jobs.dataWipe.wipe, {
		emotionalProfileId: user.profileId,
	});
	await makeAll(user);
};

describe("a data wipe (#1008)", () => {
	it("deletes the maker's ready piece and its audio", async () => {
		const user = await maker();
		const pieceId = await readyPiece(user);
		expect(bucket.size).toBe(1);

		await wipe(user);

		expect(await row(user, pieceId)).toBeNull();
		expect(bucket.size).toBe(0);
		expect(await yourPieces(user)).toEqual([]);
	});

	it("gives a waiting piece its credits and the month's minutes back", async () => {
		const user = await maker(1);
		await fillSlots(await maker(2, user.root));
		const pieceId = await started(user, 120);
		expect((await row(user, pieceId))?.state).toBe("waiting");
		expect(await total(user)).toBe(FREE - 200);

		await wipe(user);

		expect(await row(user, pieceId)).toBeNull();
		expect(await total(user)).toBe(FREE);
		expect(await openHolds(user)).toEqual([]);
		expect(await monthSeconds(user)).toBe(0);
	});

	it("takes a piece on its way first, ahead of older pieces, so its making can't charge between passes", async () => {
		const user = await maker();
		const pieceId = await started(user);
		// A full batch of older pieces, which oldest-first would take instead.
		await seedReady(user, PIECE_ERASE_BATCH);

		const more = await user.root.run((ctx) => drainPieces(ctx, user.profileId));

		expect(more).toBe(true);
		expect(await row(user, pieceId)).toBeNull();
		expect(await openHolds(user)).toEqual([]);
		expect(await total(user)).toBe(FREE);
		// The rest of the batch was the oldest pieces.
		expect(await piecesOf(user)).toHaveLength(1);

		// Its making comes back between passes: nothing is charged.
		await makeAll(user);
		expect(await total(user)).toBe(FREE);
		expect(await row(user, pieceId)).toBeNull();
	});

	it("gives a piece still being made its credits back, and its making writes nothing back; its minutes stay counted, as ElevenLabs may be making it", async () => {
		const user = await maker();
		const pieceId = await started(user, 120);
		expect(await total(user)).toBe(FREE - 200);

		// The wipe lands before the making job runs.
		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		expect(await row(user, pieceId)).toBeNull();
		expect(await total(user)).toBe(FREE);
		expect(await monthSeconds(user)).toBe(120);

		await makeAll(user);
		expect(await row(user, pieceId)).toBeNull();
		expect(bucket.size).toBe(0);
		expect(await total(user)).toBe(FREE);
		expect(await openHolds(user)).toEqual([]);
	});

	it("a making job that comes back after the wipe deletes its audio and charges nothing", async () => {
		const user = await maker();
		const pieceId = await started(user);
		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		// What the action stored before it settled.
		const audioKey = `piece/${pieceId}/audio.mp3`;
		bucket.set(audioKey, new Uint8Array(8));

		await user.root.mutation(internal.pieces.making.settle, {
			audioKey,
			c2pa: false,
			durationMs: 60_000,
			modelId: "music_v2_5",
			pieceId,
			sha256: "0",
		});

		expect(await row(user, pieceId)).toBeNull();
		expect(bucket.size).toBe(0);
		expect(await total(user)).toBe(FREE);
	});

	it("leaves someone else's pieces and their audio", async () => {
		const user = await maker(1);
		const other = await maker(2, user.root);
		await readyPiece(user);
		const theirs = await readyPiece(other);

		await wipe(user);

		expect((await row(other, theirs))?.state).toBe("ready");
		expect(bucket.size).toBe(1);
	});

	it("drains more pieces than one pass takes", async () => {
		const user = await maker();
		await seedReady(user, PIECE_ERASE_BATCH * 2 + 3);

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		await makeAll(user);

		expect(await piecesOf(user)).toEqual([]);
		expect(bucket.size).toBe(0);
	});
});

/** Account deletion past its grace period, drained to the end. */
async function deleteAccount(user: SeededUser) {
	await user.root.run((ctx) =>
		ctx.db.patch("users", user.userId, { accountStatus: "purging" })
	);
	await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
		userId: user.userId,
	});
	await makeAll(user);
}

describe("account deletion (#1008)", () => {
	it("deletes every piece and its audio, and leaves no hold open", async () => {
		const user = await maker(1);
		const other = await maker(2, user.root);
		const ready = await readyPiece(user);
		const theirs = await readyPiece(other);
		const making = await started(user);

		await deleteAccount(user);

		expect(await row(user, ready)).toBeNull();
		expect(await row(user, making)).toBeNull();
		expect(await piecesOf(user)).toEqual([]);
		expect(await openHolds(user)).toEqual([]);
		// Two ready pieces and one being made, which ElevenLabs may be billing.
		expect(await monthSeconds(user)).toBe(180);
		expect((await row(other, theirs))?.state).toBe("ready");
		expect([...bucket.keys()]).toEqual([`piece/${theirs}/audio.mp3`]);
	});

	it("drains more pieces than one pass takes before the profile goes", async () => {
		const user = await maker();
		await seedReady(user, PIECE_ERASE_BATCH * 2 + 3);

		await deleteAccount(user);

		expect(await piecesOf(user)).toEqual([]);
		expect(bucket.size).toBe(0);
		expect(
			await user.root.run((ctx) => ctx.db.get("users", user.userId))
		).toBeNull();
	});
});

describe("telling the app its words are older than a wipe (#1008)", () => {
	const erasedAt = (user: SeededUser) =>
		user.t.query(api.pieces.erasure.erasedAt, {});

	it("is null until the maker asks for a wipe, then the time they asked", async () => {
		const user = await maker(1);
		const other = await maker(2, user.root);
		expect(await erasedAt(user)).toBeNull();

		vi.setSystemTime(MID_OCT + 5000);
		await user.t.mutation(api.users.requestDataWipe, {});

		expect(await erasedAt(user)).toBe(MID_OCT + 5000);
		expect(await erasedAt(other)).toBeNull();
	});

	it("is set once deletion starts erasing, and stays if the maker signs back in", async () => {
		const user = await maker();
		await user.t.mutation(api.users.requestDeletion, {});
		vi.setSystemTime(MID_OCT + 7000);
		// The sweep claims the account; its drain hasn't run yet.
		await user.root.mutation(internal.jobs.accountDeletion.purge, {});

		await user.t.mutation(api.users.getOrCreate, { authProvider: "email" });

		expect(await erasedAt(user)).toBe(MID_OCT + 7000);
	});

	it("a deletion asked for and cancelled before anything was erased leaves it null", async () => {
		const user = await maker();
		await user.t.mutation(api.users.requestDeletion, {});

		await user.t.mutation(api.users.getOrCreate, { authProvider: "email" });

		expect(await erasedAt(user)).toBeNull();
	});
});

describe("retention (#1008)", () => {
	it("never deletes a piece, however old", async () => {
		const user = await maker();
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (prefs) {
				await ctx.db.patch("preferences", prefs._id, {
					dataRetentionPreference: "6_months",
				});
			}
		});
		await seedReady(user, 2);
		const twoYearsAgo = MID_OCT - 2 * 365 * 24 * 60 * 60 * 1000;
		await user.root.run(async (ctx) => {
			for (const piece of await ctx.db.query("pieces").collect()) {
				await ctx.db.patch("pieces", piece._id, {
					readyAt: twoYearsAgo,
					requestedAt: twoYearsAgo,
				});
			}
		});

		await user.root.mutation(internal.jobs.dataRetention.enforce, {
			tier: "6_months",
		});
		await makeAll(user);

		expect(await piecesOf(user)).toHaveLength(2);
		expect(bucket.size).toBe(2);
	});
});
