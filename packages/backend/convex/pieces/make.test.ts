// @vitest-environment edge-runtime
/**
 * Making a piece from the Make tab (#997), through `pieces.make.generate`,
 * the scheduled making and `pieces.pieces.*`, with ElevenLabs faked at
 * `fetch` and R2 faked in memory. Failure modes: a generate holds nothing,
 * or holds twice for one tap; the maker is charged anything but the price
 * shown; two pieces make at once; a price the server didn't compute is
 * accepted; a maker short of credits gets a hold anyway; the call to
 * ElevenLabs drops `music_v2_5` or `force_instrumental`, or composes from
 * a plan that doesn't add up to the length paid for; a piece that comes
 * back short is charged in full; the MP3 is stored
 * re-encoded, under another prefix or without its sha256; another user can
 * get a maker's link; a failure keeps the credits; the fake provider runs
 * where it mustn't; a tap sent offline starts a piece minutes later (#1009).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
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
import { PIECE_TAP_MAX_AGE_MS } from "./make";

const bucket = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: async (_ctx: unknown, key: string) => {
			bucket.delete(key);
		},
		getUrl: async (key: string, opts?: { expiresIn?: number }) =>
			`https://r2.test/${key}?ttl=${opts?.expiresIn}`,
		store: async (
			_ctx: unknown,
			bytes: Uint8Array,
			opts: { key: string; type: string }
		) => {
			bucket.set(opts.key, new Uint8Array(bytes));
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
/** An MP3 at 192 kbps CBR: 24 bytes a millisecond. */
const mp3Of = (ms: number) => new Uint8Array(ms * 24);
/** 30 s of it, and its sha256 (`head -c 720000 /dev/zero | shasum -a 256`). */
const MP3_30S_SHA256 =
	"943696a366338cdf1765680dd633ef600abb4a015c7c6bd3d41cd7d585bc98c8";

/** A detailed-compose response as ElevenLabs sends it: JSON, then the MP3. */
function detailed(json: unknown, audio: Uint8Array) {
	const boundary = "b0undary42";
	const enc = new TextEncoder();
	const head = enc.encode(
		`--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(json)}\r\n--${boundary}\r\nContent-Type: audio/mpeg\r\nContent-Disposition: attachment; filename="piece.mp3"\r\n\r\n`
	);
	const tail = enc.encode(`\r\n--${boundary}--\r\n`);
	const body = new Uint8Array(head.length + audio.length + tail.length);
	body.set(head, 0);
	body.set(audio, head.length);
	body.set(tail, head.length + audio.length);
	return new Response(body, {
		headers: {
			"content-type": `multipart/mixed; boundary=${boundary}`,
			"song-id": "song_123",
		},
		status: 200,
	});
}

const METADATA = {
	composition_plan: {
		negative_global_styles: [],
		positive_global_styles: ["ambient", "warm"],
		sections: [],
	},
	song_metadata: {
		description: "A warm ambient piece",
		genres: ["ambient"],
		is_explicit: false,
		languages: [],
		title: "Morning Glass",
	},
};

/** A plan as `/v1/music/plan` sends it: its sections need not add up. */
const PLAN = {
	chunks: [
		{
			duration_ms: 10_000,
			positive_styles: ["ambient"],
			text: "[Intro]\n{soft piano}",
		},
		{
			duration_ms: 25_000,
			negative_styles: ["drums"],
			positive_styles: ["piano"],
			text: "[Verse]\nRain on glass",
		},
	],
};

type Body = {
	music_length_ms?: number;
	composition_plan?: { chunks: { duration_ms: number }[] };
};

/**
 * ElevenLabs: a plan, then a piece as long as asked, less `shortMs`. The
 * length asked is the plan's sections, else `music_length_ms`.
 */
const answer =
	({ json = METADATA as unknown, shortMs = 0 } = {}) =>
	async (url: string, init: RequestInit) => {
		if (url.includes("/v1/music/plan")) {
			return new Response(JSON.stringify(PLAN), {
				headers: { "content-type": "application/json" },
			});
		}
		const body = JSON.parse(String(init.body)) as Body;
		const asked =
			body.composition_plan?.chunks.reduce((s, c) => s + c.duration_ms, 0) ??
			body.music_length_ms ??
			0;
		return detailed(json, mp3Of(asked - shortMs));
	};

const bodyOf = (call: unknown[]) =>
	JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;

let elevenlabs: ReturnType<typeof vi.fn>;

beforeEach(() => {
	bucket.clear();
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	elevenlabs = vi.fn(answer());
	vi.stubGlobal("fetch", elevenlabs);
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

const generate = (
	user: SeededUser,
	args: Partial<{
		requestId: string;
		lengthS: number;
		price: number;
		tappedAt: number;
	}> = {}
) =>
	user.t.action(api.pieces.make.generate, {
		description: "  soft rain on a window, slow piano  ",
		lengthS: 60,
		price: 100,
		requestId: crypto.randomUUID(),
		...args,
	});

const makeAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

const mine = yourPieces;

describe("generating a piece (#997)", () => {
	it("holds the price, makes the piece and charges exactly the price shown", async () => {
		const user = await maker();
		const started = await generate(user);
		expect(started.outcome).toBe("started");
		expect(await total(user)).toBe(FREE - 100);

		await makeAll(user);

		const [piece] = await mine(user);
		expect(piece).toMatchObject({
			lengthS: 60,
			price: 100,
			state: "ready",
			title: "Morning Glass",
		});
		expect(await total(user)).toBe(FREE - 100);
		const activity = await user.t.query(api.credits.activity.mine, {});
		expect(activity).toEqual([
			expect.objectContaining({
				credits: -100,
				kind: "piece",
				pending: false,
				pieceId: piece._id,
			}),
			expect.objectContaining({ kind: "refill" }),
		]);
	});

	it("asks ElevenLabs for a plan, then composes it at exactly the length paid for", async () => {
		const user = await maker();
		await generate(user, { lengthS: 120, price: 200 });
		await makeAll(user);

		expect(elevenlabs).toHaveBeenCalledTimes(2);
		const [plan, compose] = elevenlabs.mock.calls as unknown[][];
		expect(plan[0]).toContain("/v1/music/plan");
		expect(bodyOf(plan)).toEqual({
			model_id: "music_v2_5",
			music_length_ms: 120_000,
			prompt:
				"soft rain on a window, slow piano\n\nInstrumental only, with no vocals.",
		});
		expect(compose[0]).toContain("/v1/music/detailed");
		const sent = bodyOf(compose);
		expect(sent).toMatchObject({
			model_id: "music_v2_5",
			with_timestamps: false,
		});
		// A plan can't go with a prompt, a length or force_instrumental.
		expect(sent).not.toHaveProperty("prompt");
		expect(sent).not.toHaveProperty("music_length_ms");
		expect(sent).not.toHaveProperty("force_instrumental");
		// 10 s and 25 s, scaled to two minutes with their words taken out.
		expect(sent.composition_plan).toEqual({
			chunks: [
				{
					duration_ms: 34_285,
					negative_styles: ["vocals"],
					positive_styles: ["ambient"],
					text: "[Intro]",
				},
				{
					duration_ms: 85_715,
					negative_styles: ["drums", "vocals"],
					positive_styles: ["piano"],
					text: "[Verse]",
				},
			],
		});
		expect((await mine(user))[0]).toMatchObject({
			durationMs: 120_000,
			state: "ready",
		});
		expect(await total(user)).toBe(FREE - 200);
	});

	it("composes from the prompt when ElevenLabs sends no plan", async () => {
		const user = await maker();
		const compose = answer();
		elevenlabs.mockImplementation(async (url: string, init: RequestInit) =>
			url.includes("/v1/music/plan")
				? new Response("rate limited", { status: 429 })
				: await compose(url, init)
		);
		const { pieceId } = (await generate(user, { lengthS: 30, price: 50 })) as {
			pieceId: Id<"pieces">;
		};
		await makeAll(user);

		const sent = bodyOf(elevenlabs.mock.calls[1] as unknown[]);
		expect(sent).toMatchObject({
			force_instrumental: true,
			model_id: "music_v2_5",
			music_length_ms: 30_000,
			prompt:
				"soft rain on a window, slow piano\n\nInstrumental only, with no vocals.",
		});
		expect(sent).not.toHaveProperty("composition_plan");
		// As buffers: `toEqual` walks the 720,000 bytes one by one, about a
		// second of the test's five, and past them on a busy runner.
		const kept = bucket.get(`piece/${pieceId}/audio.mp3`) ?? new Uint8Array();
		expect(Buffer.from(kept).equals(mp3Of(30_000))).toBe(true);
		const stored = await user.root.run((ctx) => ctx.db.get("pieces", pieceId));
		expect(stored).toMatchObject({
			modelId: "music_v2_5",
			providerRequestId: "song_123",
			sha256: MP3_30S_SHA256,
		});
	});

	it("charges only for what came back when a piece is short", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(answer({ shortMs: 20_000 }));
		await generate(user, { lengthS: 120, price: 200 });
		await makeAll(user);

		const [piece] = await mine(user);
		expect(piece).toMatchObject({ durationMs: 100_000, state: "ready" });
		// 100 s of a 120 s piece held at 200: 166.7, rounded.
		expect(await total(user)).toBe(FREE - 167);
		const activity = await user.t.query(api.credits.activity.mine, {});
		expect(activity[0]).toMatchObject({ credits: -167, kind: "piece" });
	});

	it("charges the whole price for a piece within a second of its length", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(answer({ shortMs: 900 }));
		await generate(user);
		await makeAll(user);
		expect(await total(user)).toBe(FREE - 100);
	});

	it("titles a piece from its description when ElevenLabs sends no title", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(
			answer({
				json: { ...METADATA, song_metadata: { genres: [], languages: [] } },
			})
		);
		await generate(user, {});
		await makeAll(user);
		expect((await mine(user))[0].title).toBe("soft rain on a window, slow");
	});

	it("makes one piece at a time", async () => {
		const user = await maker();
		const first = await generate(user);
		const second = await generate(user, { lengthS: 30, price: 50 });
		expect(second).toEqual({
			outcome: "busy",
			pieceId: first.outcome === "started" ? first.pieceId : null,
		});
		expect(await total(user)).toBe(FREE - 100);

		await makeAll(user);
		expect((await generate(user, { lengthS: 30, price: 50 })).outcome).toBe(
			"started"
		);
	});

	it("holds once for a tap sent twice", async () => {
		const user = await maker();
		const requestId = crypto.randomUUID();
		const first = await generate(user, { requestId });
		const again = await generate(user, { requestId });
		expect(again).toEqual(first);
		expect(await total(user)).toBe(FREE - 100);
		expect(await mine(user)).toHaveLength(1);
	});

	it("refuses a price the server didn't compute, holding nothing", async () => {
		const user = await maker();
		expect(await generate(user, { lengthS: 120, price: 100 })).toEqual({
			outcome: "priceChanged",
			price: 200,
		});
		expect(await total(user)).toBe(FREE);
		expect(await mine(user)).toEqual([]);
		await expect(generate(user, { lengthS: 45, price: 75 })).rejects.toThrow(
			/invalid_piece/
		);
	});

	it("holds nothing when the balance can't cover the price", async () => {
		const user = await maker();
		await generate(user);
		await makeAll(user);
		expect(await generate(user, { lengthS: 180, price: 300 })).toEqual({
			outcome: "short",
			price: 300,
			total: FREE - 100,
		});
		expect(await total(user)).toBe(FREE - 100);
	});

	it("refuses a tap that arrives more than a minute late, holding nothing (#1009)", async () => {
		const user = await maker();
		const late = Date.now() - PIECE_TAP_MAX_AGE_MS - 1;
		expect(await generate(user, { tappedAt: late })).toEqual({
			outcome: "stale",
		});
		expect(await total(user)).toBe(FREE);
		expect(await mine(user)).toEqual([]);
		// Nothing spent: the same words go through on a fresh tap.
		const fresh = await generate(user, { tappedAt: Date.now() });
		expect(fresh.outcome).toBe("started");
	});

	it("tells the app the server's time, to send its tap time on (#1009)", async () => {
		const user = await maker();
		expect(await user.t.mutation(api.pieces.make.clock, {})).toBe(Date.now());
	});

	it("starts a tap that arrives within the minute, or one with no tap time (#1009)", async () => {
		const user = await maker();
		const inTime = Date.now() - PIECE_TAP_MAX_AGE_MS;
		expect((await generate(user, { tappedAt: inTime })).outcome).toBe(
			"started"
		);
		await makeAll(user);
		// An older app sends no tap time and is never stale.
		expect((await generate(user)).outcome).toBe("started");
	});

	it("lists a piece still being made, newest first", async () => {
		const user = await maker();
		await generate(user, { lengthS: 30, price: 50 });
		await makeAll(user);
		await generate(user);
		const pieces = await mine(user);
		// A slot was free, so it started at once (#1002).
		expect(pieces.map((p) => [p.state, p.lengthS])).toEqual([
			["making", 60],
			["ready", 30],
		]);
		expect(await user.t.query(api.credits.activity.mine, {})).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					credits: -100,
					kind: "piece",
					pending: true,
				}),
			])
		);
	});
});

describe("a failed piece (#997)", () => {
	it("gives the whole hold back, stores nothing and leaves no activity", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(
			async () => new Response("upstream down", { status: 500 })
		);
		await generate(user);
		await makeAll(user);

		expect(await total(user)).toBe(FREE);
		expect(await mine(user)).toEqual([]);
		expect(bucket.size).toBe(0);
		const activity = await user.t.query(api.credits.activity.mine, {});
		expect(activity.map((e) => e.kind)).toEqual(["refill"]);
	});
});

describe("playing a piece (#997)", () => {
	it("signs a one-hour link for its maker only, once it is ready", async () => {
		const user = await maker();
		const other = await maker(2, user.root);
		const { pieceId } = (await generate(user)) as { pieceId: Id<"pieces"> };
		expect(
			await user.t.query(api.pieces.pieces.playable, { pieceId })
		).toBeNull();

		await makeAll(user);

		expect(
			await user.t.query(api.pieces.pieces.playable, { pieceId })
		).toMatchObject({
			expiresAt: Date.now() + 3600 * 1000,
			url: `https://r2.test/piece/${pieceId}/audio.mp3?ttl=3600`,
		});
		expect(
			await other.t.query(api.pieces.pieces.playable, { pieceId })
		).toBeNull();
	});
});

describe("the fake music provider (#997)", () => {
	it("makes a piece without ElevenLabs where the flag is on, at its price", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		const user = await maker();
		await generate(user);
		await makeAll(user);
		expect(elevenlabs).not.toHaveBeenCalled();
		expect((await mine(user))[0]).toMatchObject({ state: "ready" });
		expect(await total(user)).toBe(FREE - 100);
	});

	it("never answers on a production deployment, even with the flag", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		vi.stubEnv("CONVEX_ENV", "production");
		const user = await maker();
		await generate(user);
		await makeAll(user);
		expect(elevenlabs).toHaveBeenCalled();
	});
});
