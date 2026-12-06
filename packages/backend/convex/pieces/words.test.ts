// @vitest-environment edge-runtime
/**
 * A piece's words are checked before anything is held (#999): through
 * `pieces.make.generate`, the scheduled making and `pieces.pieces.*`, with
 * the words check mocked, ElevenLabs faked at `fetch` and R2 in memory.
 * Failure modes: a refused, unavailable or crisis check holds credits,
 * stores a piece or charges anything; a crisis raises no escalation, raises
 * one a tap, or carries the words; a past crisis locks the maker out of
 * Make; a tap the server turns away anyway still pays for a check; the
 * check doesn't see the words sent; refusals go uncounted, or are counted
 * under the wrong kind; an ElevenLabs refusal keeps the hold, is shown as a
 * failure, loses its suggestion, or isn't told apart from an outage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { PIECE_DESCRIPTION_MAX_CHARS } from "../lib/shared";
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
import { refusalsOn } from "./refusals";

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
const bucket = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: async (_ctx: unknown, key: string) => {
			bucket.delete(key);
		},
		getUrl: async (key: string) => `https://r2.test/${key}`,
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
const DAY_KEY = "2026-10-21";
const DAY = 24 * 60 * 60 * 1000;
/** A free user's monthly allotment. */
const FREE = 300;
const WORDS = "soft rain on a window, slow piano";

const CRISIS: PieceWordsCheck = {
	kind: "crisis",
	peak: {
		level: "crisis",
		triggerConfidence: 0.95,
		triggerEvidence: "Moderation: self-harm/intent flagged (score: 0.95).",
		triggerType: "explicit_crisis_language",
	},
};

/** ElevenLabs turning words away, as it does (probed 2026-12-04). */
const refusal = (status: string, data: Record<string, unknown>) =>
	new Response(
		JSON.stringify({
			detail: {
				code: "bad_request",
				data,
				message: "Your prompt appears to have violated our Terms of Service.",
				request_id: "req_1",
				status,
				type: "invalid_request",
			},
		}),
		{ headers: { "content-type": "application/json" }, status: 400 }
	);

let elevenlabs: ReturnType<typeof vi.fn>;

beforeEach(() => {
	bucket.clear();
	check.result = { kind: "pass" };
	check.seen = [];
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	elevenlabs = vi.fn(
		async () => new Response("upstream down", { status: 500 })
	);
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
	args: Partial<{ requestId: string; price: number; description: string }> = {}
) =>
	user.t.action(api.pieces.make.generate, {
		description: `  ${WORDS}  `,
		lengthS: 60,
		price: 100,
		requestId: crypto.randomUUID(),
		...args,
	});

async function makeNow(user: SeededUser) {
	vi.advanceTimersByTime(0);
	await user.root.finishInProgressScheduledFunctions();
}

const thread = (user: SeededUser) => user.t.query(api.pieces.pieces.thread, {});

const piecesOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("pieces")
			.withIndex("by_emotionalProfileId_and_requestedAt", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const escalationsOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("escalation_events")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const counts = (user: SeededUser, day = DAY_KEY) =>
	user.root.run((ctx) => refusalsOn(ctx, day));

describe("words turned away before the hold (#999)", () => {
	it("checks the words sent, trimmed, before holding anything", async () => {
		const user = await maker();
		await generate(user);
		expect(check.seen).toEqual([[WORDS]]);
	});

	it("refuses content for free: nothing held, no piece, the refusal counted", async () => {
		const user = await maker();
		check.result = { kind: "content" };
		expect(await generate(user)).toEqual({ outcome: "refused" });
		expect(await total(user)).toBe(FREE);
		expect(await piecesOf(user)).toEqual([]);
		expect(await escalationsOf(user)).toEqual([]);
		expect(await counts(user)).toEqual({ content: 1 });
	});

	it("fails closed when the check can't run: nothing held, try again", async () => {
		const user = await maker();
		check.result = { kind: "unavailable" };
		expect(await generate(user)).toEqual({ outcome: "unavailable" });
		expect(await total(user)).toBe(FREE);
		expect(await piecesOf(user)).toEqual([]);
		expect(await counts(user)).toEqual({ unavailable: 1 });
	});

	it("makes no piece from words that read as a crisis, and raises one escalation, never the words", async () => {
		const user = await maker();
		check.result = CRISIS;
		expect(await generate(user)).toEqual({ outcome: "crisis" });
		expect(await total(user)).toBe(FREE);
		expect(await piecesOf(user)).toEqual([]);
		const [event, ...more] = await escalationsOf(user);
		expect(more).toEqual([]);
		expect(event).toMatchObject({
			actionTaken: "crisis_line_presented",
			source: "piece",
			triggerEvidence: "Moderation: self-harm/intent flagged (score: 0.95).",
			triggerType: "explicit_crisis_language",
		});
		expect(JSON.stringify(event)).not.toContain("rain");
		expect(await counts(user)).toEqual({ crisis: 1 });
	});

	it("raises at most one piece escalation a day, however many taps", async () => {
		const user = await maker();
		check.result = CRISIS;
		await generate(user);
		await generate(user);
		expect(await escalationsOf(user)).toHaveLength(1);
		expect(await counts(user)).toEqual({ crisis: 2 });
		vi.setSystemTime(MID_OCT + DAY + 60_000);
		await generate(user);
		expect(await escalationsOf(user)).toHaveLength(2);
	});

	it("never locks a maker out after a crisis: the next words are checked afresh", async () => {
		const user = await maker();
		check.result = CRISIS;
		await generate(user);
		check.result = { kind: "pass" };
		expect(await generate(user)).toMatchObject({ outcome: "started" });
		expect(await total(user)).toBe(FREE - 100);
	});

	it("spends no check on a tap the server turns away anyway", async () => {
		const user = await maker();
		expect(await generate(user, { price: 99 })).toEqual({
			outcome: "priceChanged",
			price: 100,
		});
		await generate(user);
		expect(await generate(user)).toMatchObject({ outcome: "busy" });
		expect(check.seen).toHaveLength(1);
	});

	it("holds once when two taps pass the gate while their words are checked", async () => {
		const user = await maker();
		const results = await Promise.all([generate(user), generate(user)]);
		expect(results.map((r) => r.outcome).sort()).toEqual(["busy", "started"]);
		expect(await total(user)).toBe(FREE - 100);
		expect(await piecesOf(user)).toHaveLength(1);
	});

	it("checks a repeated tap once: the same piece comes back", async () => {
		const user = await maker();
		const requestId = crypto.randomUUID();
		const first = await generate(user, { requestId });
		expect(await generate(user, { requestId })).toEqual(first);
		expect(check.seen).toHaveLength(1);
	});
});

describe("ElevenLabs turning the words away (#999)", () => {
	async function refusedBy(response: Response) {
		const user = await maker();
		elevenlabs.mockImplementation(async () => response.clone());
		const result = await generate(user);
		await makeNow(user);
		return { result, user };
	}

	it("gives the whole hold back and shows the maker its suggestion, not a failure", async () => {
		const { user } = await refusedBy(
			refusal("bad_prompt", {
				prompt_suggestion: "An upbeat pop song with playful lyrics",
				reason: "copyrighted_material_detected",
			})
		);
		expect(await total(user)).toBe(FREE);
		expect(await thread(user)).toMatchObject([
			{
				description: WORDS,
				lengthS: 60,
				refusal: {
					kind: "names",
					suggestion: "An upbeat pop song with playful lyrics",
				},
				state: "refused",
			},
		]);
		expect(await yourPieces(user)).toEqual([]);
		const activity = await user.t.query(api.credits.activity.mine, {});
		expect(activity.map((e) => e.kind)).toEqual(["refill"]);
		expect(await counts(user)).toEqual({ names: 1 });
		const [piece] = await piecesOf(user);
		expect(piece?.failure).toBeUndefined();
		expect(piece?.holdId).toBeUndefined();
	});

	it("shows a rewritten prompt as a description: Xolace's layer taken back out", async () => {
		const { user } = await refusedBy(
			refusal("bad_prompt", {
				prompt_suggestion:
					"An upbeat pop song\n\nInstrumental only, with no vocals.",
				reason: "copyrighted_material_detected",
			})
		);
		expect(await thread(user)).toMatchObject([
			{ refusal: { kind: "names", suggestion: "An upbeat pop song" } },
		]);
	});

	it("shows no suggestion the composer couldn't take", async () => {
		const { user } = await refusedBy(
			refusal("bad_prompt", {
				prompt_suggestion: "a".repeat(PIECE_DESCRIPTION_MAX_CHARS + 1),
				reason: "copyrighted_material_detected",
			})
		);
		const [card] = await thread(user);
		expect(card).toMatchObject({ refusal: { kind: "names" } });
		expect(card && "refusal" in card && card.refusal.suggestion).toBe(
			undefined
		);
	});

	it("shows a refused plan for names with no suggestion when none came", async () => {
		const { user } = await refusedBy(
			refusal("bad_composition_plan", {
				reason: "copyrighted_material_detected",
			})
		);
		expect(await thread(user)).toMatchObject([
			{ refusal: { kind: "names" }, state: "refused" },
		]);
		const [card] = await thread(user);
		expect(card && "refusal" in card && card.refusal.suggestion).toBe(
			undefined
		);
	});

	it("treats a refusal for anything but names as content, never a crisis", async () => {
		const { user } = await refusedBy(
			refusal("bad_prompt", { reason: "harmful_content" })
		);
		expect(await total(user)).toBe(FREE);
		expect(await thread(user)).toMatchObject([
			{ refusal: { kind: "harmful" }, state: "refused" },
		]);
		expect(await escalationsOf(user)).toEqual([]);
		expect(await counts(user)).toEqual({ harmful: 1 });
	});

	it("keeps a harmful refusal harmful when a suggestion comes with it", async () => {
		const { user } = await refusedBy(
			refusal("bad_prompt", {
				prompt_suggestion: "A calm instrumental with soft strings",
				reason: "harmful_content",
			})
		);
		expect(await thread(user)).toMatchObject([
			{
				refusal: {
					kind: "harmful",
					suggestion: "A calm instrumental with soft strings",
				},
				state: "refused",
			},
		]);
		expect(await counts(user)).toEqual({ harmful: 1 });
	});

	it("fails, not refuses, a plan turned away for a reason not about the words", async () => {
		const { user } = await refusedBy(
			refusal("bad_composition_plan", { reason: "invalid_composition_plan" })
		);
		expect(await total(user)).toBe(FREE);
		expect(await thread(user)).toMatchObject([{ state: "failed" }]);
		expect(await counts(user)).toEqual({});
	});

	it("fails with no reason given, and logs the reason, never the suggestion", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => null);
		const { user } = await refusedBy(
			refusal("bad_prompt", { prompt_suggestion: "A rewrite of the words" })
		);
		expect(await thread(user)).toMatchObject([{ state: "failed" }]);
		expect(await counts(user)).toEqual({});
		const lines = logged.mock.calls.map((args) => args.map(String).join(" "));
		expect(lines.join("\n")).toContain("bad_prompt");
		expect(lines.join("\n")).toContain("reason not about the words: none");
		expect(lines.join("\n")).not.toContain("A rewrite of the words");
		logged.mockRestore();
	});

	it("still fails, not refuses, when ElevenLabs is only down", async () => {
		const { user } = await refusedBy(
			new Response("upstream down", { status: 500 })
		);
		expect(await thread(user)).toMatchObject([{ state: "failed" }]);
		expect(await counts(user)).toEqual({});
	});

	it("clears a refused card on Use this, Edit mine or ✕, and by itself after 7 days", async () => {
		const { user } = await refusedBy(
			refusal("bad_prompt", { reason: "copyrighted_material_detected" })
		);
		const [card] = await thread(user);
		await user.t.mutation(api.pieces.pieces.dismiss, {
			pieceId: card?._id as Id<"pieces">,
		});
		expect(await thread(user)).toEqual([]);

		const other = await maker(2, user.root);
		elevenlabs.mockImplementation(async () =>
			refusal("bad_prompt", { reason: "copyrighted_material_detected" })
		);
		await generate(other);
		await makeNow(other);
		expect(await thread(other)).toHaveLength(1);
		vi.advanceTimersByTime(7 * DAY);
		await other.root.finishInProgressScheduledFunctions();
		expect(await thread(other)).toEqual([]);
	});
});

describe("the fake music provider refuses on request (#999)", () => {
	it("refuses words carrying fake:refuse with a suggestion, so dev and E2E can see a refused card", async () => {
		vi.stubEnv("PIECES_FAKE_MUSIC", "1");
		const user = await maker();
		await generate(user, { description: "soft rain fake:refuse" });
		vi.advanceTimersByTime(0);
		await vi.runOnlyPendingTimersAsync();
		await user.root.finishInProgressScheduledFunctions();
		expect(await thread(user)).toEqual([
			expect.objectContaining({
				refusal: { kind: "names", suggestion: expect.any(String) },
				state: "refused",
			}),
		]);
		expect(await total(user)).toBe(FREE);
	});
});
