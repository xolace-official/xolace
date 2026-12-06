// @vitest-environment edge-runtime
/**
 * A piece with lyrics (#1000), through `pieces.make.generate`, the
 * scheduled making and `pieces.pieces.thread`, with the words check
 * mocked, ElevenLabs faked at `fetch` and R2 in memory. Failure modes:
 * lyrics go unchecked, or are checked apart from the description, or after
 * a hold; lyrics the check turns away still hold credits or store a piece;
 * a song is stored or made as an instrumental, or blank lyrics make a song;
 * the lyrics never reach ElevenLabs, or lose their words to the
 * instrumental plan; word timestamps go unasked or unkept; a failed or
 * refused card loses the lyrics "Use these words" puts back; lyrics past
 * the limit are accepted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { PIECE_LYRICS_MAX_CHARS } from "../lib/shared";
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

const check = vi.hoisted(() => ({
	result: { kind: "pass" } as PieceWordsCheck,
	seen: [] as string[][],
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async (parts: string[]) => {
		check.seen.push(parts);
		return check.result;
	},
}));
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: async () => undefined,
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: async (_ctx: unknown, _bytes: Uint8Array, opts: { key: string }) =>
			opts.key,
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
const DESCRIPTION = "warm acoustic guitar, gentle and hopeful";
const LYRICS = "Morning finds the window first\nLight comes in before I do";

/** A detailed-compose response: JSON, then an MP3 as long as asked. */
function detailed(json: unknown, ms: number) {
	const boundary = "b0undary42";
	const enc = new TextEncoder();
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

/** ElevenLabs' plan for a song, its lyrics laid out as it did when probed. */
const SONG_PLAN = {
	chunks: [
		{
			duration_ms: 60_000,
			negative_styles: [],
			positive_styles: ["acoustic guitar", "soft female vocal"],
			text: `[Verse 1]\n${LYRICS}`,
		},
	],
};

/** The JSON part of a song's detailed compose, as probed on 2026-12-04. */
const SONG_JSON = {
	song_metadata: { genres: [], is_explicit: null, languages: [], title: null },
	words_timestamps: [
		{ end_ms: 11_060, start_ms: 10_000, word: "Morning" },
		{ end_ms: 11_680, start_ms: 11_220, word: "finds" },
	],
};

let elevenlabs: ReturnType<typeof vi.fn>;

beforeEach(() => {
	check.result = { kind: "pass" };
	check.seen = [];
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	elevenlabs = vi.fn(async (url: string) =>
		url.includes("/v1/music/plan")
			? new Response(JSON.stringify(SONG_PLAN))
			: detailed(SONG_JSON, 120_000)
	);
	vi.stubGlobal("fetch", elevenlabs);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

async function maker() {
	const user = await asNewUser(1);
	await cancelWelcome(user.root);
	return user;
}

const total = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).total;

const generate = (user: SeededUser, lyrics?: string) =>
	user.t.action(api.pieces.make.generate, {
		description: DESCRIPTION,
		lengthS: 120,
		lyrics,
		price: 200,
		requestId: crypto.randomUUID(),
	});

const makeAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

/** The making only: not the 7 days that clear a failed or refused card. */
async function makeOnce(user: SeededUser) {
	vi.advanceTimersByTime(0);
	await user.root.finishInProgressScheduledFunctions();
}

const bodyOf = (call: unknown) =>
	JSON.parse(String((call as [string, RequestInit])[1].body)) as Record<
		string,
		unknown
	>;

const stored = (user: SeededUser, pieceId: Id<"pieces">) =>
	user.root.run((ctx) => ctx.db.get("pieces", pieceId));

describe("checking lyrics with the description (#1000)", () => {
	it("checks the description and the lyrics together, before anything is held", async () => {
		const user = await maker();
		check.result = { kind: "content" };
		expect(await generate(user, `  ${LYRICS}  `)).toEqual({
			outcome: "refused",
		});
		expect(check.seen).toEqual([[DESCRIPTION, LYRICS]]);
		expect(await total(user)).toBe(FREE);
		expect(await user.t.query(api.pieces.pieces.thread, {})).toEqual([]);
	});

	it("checks the description alone for an instrumental", async () => {
		const user = await maker();
		await generate(user, "   ");
		expect(check.seen).toEqual([[DESCRIPTION]]);
	});
});

describe("making a piece with lyrics (#1000)", () => {
	it("sends the lyrics, sings them, keeps them and their word timings", async () => {
		const user = await maker();
		const started = await generate(user, LYRICS);
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		await makeAll(user);

		const [plan, compose] = elevenlabs.mock.calls;
		expect(bodyOf(plan).prompt).toBe(
			`${DESCRIPTION}\n\nSung, with these lyrics exactly as written:\n${LYRICS}`
		);
		const sent = bodyOf(compose);
		expect(sent.with_timestamps).toBe(true);
		expect(sent.composition_plan).toEqual({
			chunks: [{ ...SONG_PLAN.chunks[0], duration_ms: 120_000 }],
		});
		expect(await stored(user, started.pieceId)).toMatchObject({
			instrumental: false,
			lyrics: LYRICS,
			state: "ready",
			// No title came back with a plan: the description's first words.
			title: "warm acoustic guitar, gentle and hopeful",
			wordTimestamps: [
				{ endMs: 11_060, startMs: 10_000, word: "Morning" },
				{ endMs: 11_680, startMs: 11_220, word: "finds" },
			],
		});
		expect(await total(user)).toBe(FREE - 200);
		const [card] = await yourPieces(user);
		expect(card).toMatchObject({ instrumental: false, state: "ready" });
	});

	it("makes blank lyrics an instrumental, with no lyrics kept", async () => {
		const user = await maker();
		const started = await generate(user, " \n ");
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		const piece = await stored(user, started.pieceId);
		expect(piece?.instrumental).toBe(true);
		expect(piece).not.toHaveProperty("lyrics");
	});

	it("turns away lyrics past the limit before any check", async () => {
		const user = await maker();
		await expect(
			generate(user, "a".repeat(PIECE_LYRICS_MAX_CHARS + 1))
		).rejects.toThrow(/invalid_piece|offered lengths/);
		expect(check.seen).toEqual([]);
	});
});

describe("a card that hands the lyrics back (#1000)", () => {
	it("keeps a failed piece's lyrics for Use these words", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(
			async () => new Response("upstream down", { status: 500 })
		);
		await generate(user, LYRICS);
		await makeOnce(user);
		const [card] = await user.t.query(api.pieces.pieces.thread, {});
		expect(card).toMatchObject({
			description: DESCRIPTION,
			lengthS: 120,
			lyrics: LYRICS,
			state: "failed",
		});
	});

	it("keeps a refused piece's lyrics for Edit mine", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(
			async () =>
				new Response(
					JSON.stringify({
						detail: {
							data: { reason: "copyrighted_material_detected" },
							status: "bad_prompt",
						},
					}),
					{ status: 400 }
				)
		);
		await generate(user, LYRICS);
		await makeOnce(user);
		const [card] = await user.t.query(api.pieces.pieces.thread, {});
		expect(card).toMatchObject({ lyrics: LYRICS, state: "refused" });
	});

	it("sends no lyrics on an instrumental's failed card", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(
			async () => new Response("upstream down", { status: 500 })
		);
		await generate(user);
		await makeOnce(user);
		const [card] = await user.t.query(api.pieces.pieces.thread, {});
		expect(card).not.toHaveProperty("lyrics");
	});
});

describe("the full-screen player's piece (#1006)", () => {
	const listen = (user: SeededUser, pieceId: Id<"pieces">) =>
		user.t.query(api.pieces.pieces.listen, { pieceId });

	it("gives its maker the piece with its word timings, once it is ready", async () => {
		const user = await maker();
		const started = await generate(user, LYRICS);
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		expect(await listen(user, started.pieceId)).toBeNull();

		await makeAll(user);

		expect(await listen(user, started.pieceId)).toEqual({
			_id: started.pieceId,
			durationSec: 120,
			instrumental: false,
			isNew: true,
			origin: "make",
			title: "warm acoustic guitar, gentle and hopeful",
			words: [
				{ endMs: 11_060, startMs: 10_000, word: "Morning" },
				{ endMs: 11_680, startMs: 11_220, word: "finds" },
			],
		});
	});

	it("gives no one else the maker's piece", async () => {
		const user = await maker();
		const other = await asNewUser(2, user.root);
		const started = await generate(user, LYRICS);
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		await makeAll(user);
		expect(await listen(other, started.pieceId)).toBeNull();
	});

	it("carries no words for an instrumental, so it shows no lyrics", async () => {
		const user = await maker();
		const started = await generate(user);
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		await makeAll(user);
		const piece = await listen(user, started.pieceId);
		expect(piece).toMatchObject({ instrumental: true });
		expect(piece).not.toHaveProperty("words");
	});

	it("on the fake, follows the 10-second fixture with a breath between lines", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		const user = await maker();
		const started = await generate(user, LYRICS);
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		await makeAll(user);
		const words = (await listen(user, started.pieceId))?.words ?? [];
		expect(words.map((w) => w.word).join(" ")).toBe(LYRICS.replace("\n", " "));
		// The fixture plays 10 s, whatever length was asked for.
		expect(words.at(-1)?.endMs).toBeLessThanOrEqual(10_000);
		// "first" ends line one, "Light" starts line two.
		const [first, light] = [words[4], words[5]];
		expect((light?.startMs ?? 0) - (first?.endMs ?? 0)).toBeGreaterThanOrEqual(
			500
		);
	});
});
