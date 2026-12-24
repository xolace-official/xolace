import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { cancelWelcome } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const check = vi.hoisted(() => ({
	result: { kind: "pass" } as PieceWordsCheck,
	seen: [] as string[][],
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: (parts: string[]) => {
		check.seen.push(parts);
		return Promise.resolve(check.result);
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

const MID_OCT = Date.UTC(2026, 9, 21, 12);
const FREE = 300;
const DESCRIPTION = "warm acoustic guitar, gentle and hopeful";
const LYRICS = "Morning finds the window first\nLight comes in before I do";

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
			? Response.json(SONG_PLAN)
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
});
