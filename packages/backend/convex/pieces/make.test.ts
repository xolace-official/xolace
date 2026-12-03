// @vitest-environment edge-runtime
/**
 * Making a piece from the Make tab (#997), through `pieces.make.generate`,
 * the scheduled making and `pieces.pieces.*`, with ElevenLabs faked at
 * `fetch` and R2 faked in memory. Failure modes: a generate holds nothing,
 * or holds twice for one tap; the maker is charged anything but the price
 * shown; two pieces make at once; a price the server didn't compute is
 * accepted; a maker short of credits gets a hold anyway; the call to
 * ElevenLabs drops `music_v2_5` or `force_instrumental`; the MP3 is stored
 * re-encoded, under another prefix or without its sha256; another user can
 * get a maker's link; a failure keeps the credits; the fake provider runs
 * where it mustn't.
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
/** "abc", and its sha256 (FIPS 180-2's worked example). */
const MP3 = new TextEncoder().encode("abc");
const MP3_SHA256 =
	"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

/** A detailed-compose response as ElevenLabs sends it: JSON, then the MP3. */
function detailed(json: unknown, audio: Uint8Array = MP3) {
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
			"request-id": "req_123",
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

let elevenlabs: ReturnType<typeof vi.fn>;

beforeEach(() => {
	bucket.clear();
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	elevenlabs = vi.fn(async () => detailed(METADATA));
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
	args: Partial<{ requestId: string; lengthS: number; price: number }> = {}
) =>
	user.t.mutation(api.pieces.make.generate, {
		description: "  soft rain on a window, slow piano  ",
		lengthS: 60,
		price: 100,
		requestId: crypto.randomUUID(),
		...args,
	});

const makeAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

const mine = (user: SeededUser) => user.t.query(api.pieces.pieces.mine, {});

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

	it("asks ElevenLabs for an instrumental on music_v2_5 and keeps the MP3 as sent", async () => {
		const user = await maker();
		const { pieceId } = (await generate(user, { lengthS: 30, price: 50 })) as {
			pieceId: Id<"pieces">;
		};
		await makeAll(user);

		expect(elevenlabs).toHaveBeenCalledOnce();
		const [url, init] = elevenlabs.mock.calls[0] as [string, RequestInit];
		expect(url).toContain("/v1/music/detailed");
		expect(JSON.parse(String(init.body))).toMatchObject({
			force_instrumental: true,
			model_id: "music_v2_5",
			music_length_ms: 30_000,
			prompt: "soft rain on a window, slow piano",
		});
		expect(bucket.get(`piece/${pieceId}/audio.mp3`)).toEqual(MP3);
		const stored = await user.root.run((ctx) => ctx.db.get("pieces", pieceId));
		expect(stored).toMatchObject({
			modelId: "music_v2_5",
			providerRequestId: "req_123",
			sha256: MP3_SHA256,
		});
	});

	it("titles a piece from its description when ElevenLabs sends no title", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(async () =>
			detailed({ ...METADATA, song_metadata: { genres: [], languages: [] } })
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

	it("lists a piece still being made, newest first", async () => {
		const user = await maker();
		await generate(user, { lengthS: 30, price: 50 });
		await makeAll(user);
		await generate(user);
		const pieces = await mine(user);
		expect(pieces.map((p) => [p.state, p.lengthS])).toEqual([
			["waiting", 60],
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
	it("makes a piece without ElevenLabs where the flag is on", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		const user = await maker();
		await generate(user);
		await makeAll(user);
		expect(elevenlabs).not.toHaveBeenCalled();
		expect((await mine(user))[0]).toMatchObject({ state: "ready" });
	});

	it("never answers on a production deployment, even with the flag", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		vi.stubEnv("CONVEX_ENV", "production");
		const user = await maker();
		await generate(user);
		await makeAll(user);
		expect(elevenlabs).toHaveBeenCalledOnce();
	});
});
