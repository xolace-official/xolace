// @vitest-environment edge-runtime
/**
 * A maker's section plan (#1001), through `pieces.draft.sections`,
 * `pieces.make.generate`, the scheduled making and `pieces.pieces.thread`,
 * with the model and the words check mocked, ElevenLabs faked at `fetch`
 * and R2 in memory. Failure modes: drafting sections holds credits or
 * stores anything, drafts lines from words the check turns away, or runs
 * past the day's drafts; a plan's names, styles or lines skip the words
 * check, or are checked after the hold; a plan past ElevenLabs' limits or
 * with styles that aren't English is accepted; ElevenLabs is asked to plan
 * over the maker's plan, or the plan isn't the one composed and kept; the
 * plan's lines aren't kept as the piece's lyrics; a failed card loses the
 * plan "Use these words" puts back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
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
	checkPieceWords: async (parts: string[]) => {
		check.seen.push(parts);
		return check.result;
	},
}));
const model = vi.hoisted(() => ({
	asked: [] as unknown[],
	reply: null as unknown,
}));
vi.mock("../ai/pieces/drafting", () => ({
	draftSections: async (ask: unknown) => {
		model.asked.push(ask);
		return model.reply;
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
const limit = vi.hoisted(() => ({ ok: true }));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => limit),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => false));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
/** A free user's monthly allotment. */
const FREE = 300;
const DESCRIPTION = "warm acoustic guitar, gentle and hopeful";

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

const PLAN = {
	sections: [
		{ name: "Intro", styles: ["soft piano"], weight: 1 },
		{
			lines: "Morning finds the window first\nLight comes in",
			name: "Verse",
			styles: ["close vocal"],
			weight: 2,
		},
		{
			lines: "Let the day come through",
			name: "Chorus",
			styles: [],
			weight: 2,
		},
		{ name: "Outro", styles: ["fade"], weight: 1 },
	],
	styles: ["warm", "unhurried"],
};
const PLAN_LYRICS =
	"Morning finds the window first\nLight comes in\n\nLet the day come through";

const INSTRUMENTAL = {
	...PLAN,
	sections: PLAN.sections.map(({ lines: _, ...s }) => s),
};

let elevenlabs: ReturnType<typeof vi.fn>;

beforeEach(() => {
	check.result = { kind: "pass" };
	check.seen = [];
	model.asked = [];
	model.reply = PLAN;
	limit.ok = true;
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	elevenlabs = vi.fn(async () =>
		detailed({ song_metadata: { title: "Window" } }, 60_000)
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

const generate = (user: SeededUser, sections: unknown = PLAN) =>
	user.t.action(api.pieces.make.generate, {
		description: DESCRIPTION,
		lengthS: 60,
		price: 100,
		requestId: crypto.randomUUID(),
		sections: sections as typeof PLAN,
	});

const bodyOf = (call: unknown) =>
	JSON.parse(String((call as [string, RequestInit])[1].body)) as Record<
		string,
		unknown
	>;

const stored = (user: SeededUser, pieceId: Id<"pieces">) =>
	user.root.run((ctx) => ctx.db.get("pieces", pieceId));

describe("generate with a section plan", () => {
	it("checks the description and every word of the plan together, before anything is held", async () => {
		const user = await maker();
		check.result = { kind: "content" };
		expect(await generate(user)).toEqual({ outcome: "refused" });
		expect(check.seen).toHaveLength(1);
		const words = check.seen[0].join("\n");
		for (const part of [
			DESCRIPTION,
			"Intro",
			"Outro",
			"soft piano",
			"warm",
			"Morning finds the window first",
			"Let the day come through",
		]) {
			expect(words).toContain(part);
		}
		expect(await total(user)).toBe(FREE);
		expect(await user.t.query(api.pieces.pieces.thread, {})).toEqual([]);
	});
});

describe("making a piece from a section plan", () => {
	it("composes the maker's plan without asking ElevenLabs to plan, and keeps the plan, its lines and what was composed", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(async (_url: string, init: RequestInit) =>
			detailed(
				{
					composition_plan: JSON.parse(String(init.body)).composition_plan,
					song_metadata: { title: "Window" },
				},
				60_000
			)
		);
		const started = await generate(user);
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(elevenlabs).toHaveBeenCalledTimes(1);
		const [url] = elevenlabs.mock.calls[0] as [string];
		expect(url).toContain("/v1/music/detailed");
		const sent = bodyOf(elevenlabs.mock.calls[0]);
		const chunks = (sent.composition_plan as { chunks: { text: string }[] })
			.chunks;
		expect(chunks.map((c) => c.text)).toEqual([
			"[Intro]",
			"[Verse]\nMorning finds the window first\nLight comes in",
			"[Chorus]\nLet the day come through",
			"[Outro]",
		]);
		expect(sent.with_timestamps).toBe(true);

		const piece = await stored(user, started.pieceId);
		expect(piece).toMatchObject({
			instrumental: false,
			lyrics: PLAN_LYRICS,
			sections: PLAN,
			state: "ready",
		});
		expect(JSON.parse(piece?.compositionPlan ?? "null")).toEqual(
			sent.composition_plan
		);
	});

	it("stores a plan with no lines as an instrumental, with no lyrics", async () => {
		const user = await maker();
		const started = await generate(user, INSTRUMENTAL);
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		const piece = await stored(user, started.pieceId);
		expect(piece?.instrumental).toBe(true);
		expect(piece).not.toHaveProperty("lyrics");
		expect(piece?.sections).toEqual(INSTRUMENTAL);
	});

	it("turns away a plan outside the limits, or with styles that aren't English, before any check", async () => {
		const user = await maker();
		for (const plan of [
			{ ...PLAN, sections: [] },
			{
				...PLAN,
				sections: Array.from({ length: 9 }, () => PLAN.sections[0]),
			},
			{ ...PLAN, styles: ["guitarra cálida"] },
			{ ...PLAN, sections: [{ ...PLAN.sections[0], weight: 5 }] },
			{ ...PLAN, sections: [{ ...PLAN.sections[0], name: " " }] },
			{
				...PLAN,
				sections: [{ ...PLAN.sections[1], lines: "y".repeat(201) }],
			},
		]) {
			await expect(generate(user, plan)).rejects.toThrow(/invalid_piece|words/);
		}
		expect(check.seen).toEqual([]);
	});
});

describe("a failed card hands the plan back", () => {
	it("keeps a failed piece's plan and lines for Use these words", async () => {
		const user = await maker();
		elevenlabs.mockImplementation(
			async () => new Response("upstream down", { status: 500 })
		);
		await generate(user);
		vi.advanceTimersByTime(0);
		await user.root.finishInProgressScheduledFunctions();
		const [card] = await user.t.query(api.pieces.pieces.thread, {});
		expect(card).toMatchObject({
			description: DESCRIPTION,
			lyrics: PLAN_LYRICS,
			sections: PLAN,
			state: "failed",
		});
	});
});

const draft = (
	user: SeededUser,
	ask: { sung: boolean; lyrics?: string; description?: string }
) =>
	user.t.action(api.pieces.draft.sections, {
		description: DESCRIPTION,
		lengthS: 60,
		...ask,
	});

const nothingKept = async (user: SeededUser) => {
	expect(await total(user)).toBe(FREE);
	expect(await user.root.run((ctx) => ctx.db.query("pieces").take(1))).toEqual(
		[]
	);
};

describe("drafting sections (free, nothing kept)", () => {
	it("drafts the parts and styles from the description, holding and storing nothing", async () => {
		const user = await maker();
		expect(await draft(user, { sung: true })).toEqual({
			outcome: "drafted",
			sections: PLAN,
		});
		expect(model.asked).toEqual([
			{ description: DESCRIPTION, lengthS: 60, sung: true },
		]);
		await nothingKept(user);
	});

	it("checks the description and the maker's lyrics before drafting lines for them", async () => {
		const user = await maker();
		await draft(user, { lyrics: "  My own line  ", sung: true });
		expect(check.seen).toEqual([[DESCRIPTION, "My own line"]]);
		expect(model.asked).toEqual([
			{
				description: DESCRIPTION,
				lengthS: 60,
				lyrics: "My own line",
				sung: true,
			},
		]);
	});

	it("drafts no lines from words that read as a crisis, and raises the escalation", async () => {
		const user = await maker();
		check.result = { kind: "crisis" };
		expect(await draft(user, { sung: true })).toEqual({ outcome: "crisis" });
		expect(model.asked).toEqual([]);
		const escalations = await user.root.run((ctx) =>
			ctx.db.query("escalation_events").take(5)
		);
		expect(escalations.map((e) => e.source)).toEqual(["piece"]);
		await nothingKept(user);
	});

	it("drafts no lines from words the safeguard rejects", async () => {
		const user = await maker();
		check.result = { kind: "content" };
		expect(await draft(user, { sung: true })).toEqual({ outcome: "refused" });
		expect(model.asked).toEqual([]);
	});

	it("drafts an instrumental's parts without a words check, and without the maker's lyrics", async () => {
		const user = await maker();
		await draft(user, { lyrics: "Lines left with Lyrics off", sung: false });
		expect(check.seen).toEqual([]);
		expect(model.asked).toEqual([
			{ description: DESCRIPTION, lengthS: 60, sung: false },
		]);
	});

	it("keeps the sheet as it was when the model doesn't answer, or there's nothing to draft from", async () => {
		const user = await maker();
		model.reply = null;
		expect(await draft(user, { sung: false })).toEqual({ outcome: "kept" });
		expect(await draft(user, { description: "  ", sung: false })).toEqual({
			outcome: "kept",
		});
		await nothingKept(user);
	});

	it("shares Draft for me's daily drafts", async () => {
		const user = await maker();
		limit.ok = false;
		expect(await draft(user, { sung: true })).toEqual({ outcome: "spent" });
		expect(model.asked).toEqual([]);
		expect(check.seen).toEqual([]);
	});
});
