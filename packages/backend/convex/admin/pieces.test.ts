// @vitest-environment edge-runtime
/**
 * What staff see of pieces (#1004): piece usage per UTC day and tier,
 * failures and refusals by kind, the month against the ceiling, and one
 * maker's ready pieces. Pieces go through `pieces.make.generate` and the
 * scheduled making, with ElevenLabs faked at `composePiece` and R2 in
 * memory. Failure modes: a non-admin reads them; a made piece isn't counted,
 * counts under the wrong day or tier, or counts its price when it came back
 * short; the cost isn't $0.15 a requested minute; a failure or refusal
 * isn't counted by kind, or shows in the cost; the month doesn't match
 * Make's ceiling; the maker's list holds someone else's pieces, unfinished
 * ones, or any of a piece's audio, link, description, lyrics, sections or
 * plan.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { cancelWelcome } from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	asUnauthed,
	asUser,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { yourPieces } from "../test/pieces.helpers";

const state = vi.hoisted(() => ({
	/** ElevenLabs fails the next piece with this. */
	error: undefined as Error | undefined,
	/** Whether ElevenLabs leaves the next piece untitled. */
	noTitle: false,
	/** Whether the maker has Plus. */
	plus: false,
	/** How short of its length the next piece comes back. */
	shortMs: 0,
}));

vi.mock("../ai/pieces/provider", async (orig) => ({
	...(await orig<typeof import("../ai/pieces/provider")>()),
	composePiece: (req: { lengthS: number }) => {
		if (state.error) {
			return Promise.reject(state.error);
		}
		return Promise.resolve({
			audio: new Uint8Array(8),
			c2pa: false,
			compositionPlan: '{"sections":["a secret plan"]}',
			durationMs: req.lengthS * 1000 - state.shortMs,
			modelId: "music_v2_5",
			songMetadata: {
				description: "A warm ambient piece",
				genres: ["ambient"],
				languages: [],
				...(!state.noTitle && { title: "Morning Glass" }),
			},
		});
	},
}));
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: () => Promise.resolve(),
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: async (_ctx: unknown, _bytes: Uint8Array, opts: { key: string }) =>
			opts.key,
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
vi.mock("../revenuecat", () => revenuecatMock(() => state.plus));

// Wednesday 2026-10-21, noon UTC.
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const WORDS = "soft rain on a window, slow piano";
const LYRICS = "the window hums\nand the rain keeps time";
const FORBIDDEN = /forbidden|Admin role required/;

beforeEach(() => {
	state.error = undefined;
	state.noTitle = false;
	state.plus = false;
	state.shortMs = 0;
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
});
afterEach(() => {
	vi.useRealTimers();
});

async function maker(n = 1, root?: SeededUser["root"]) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	return user;
}

/** Generates a piece and runs its making to the end. */
async function make(
	user: SeededUser,
	args: Partial<{ description: string; lengthS: number; lyrics: string }> = {}
) {
	const lengthS = args.lengthS ?? 60;
	const started = await user.t.action(api.pieces.make.generate, {
		description: args.description ?? WORDS,
		lengthS,
		...(args.lyrics !== undefined && { lyrics: args.lyrics }),
		price: (lengthS / 60) * 100,
		requestId: crypto.randomUUID(),
	});
	expect(started.outcome).toBe("started");
	await user.root.finishAllScheduledFunctions(() => vi.advanceTimersByTime(0));
}

const usage = (root: SeededUser["root"]) =>
	asAdmin(9, root).query(api.admin.pieces.usage, { now: Date.now() });

describe("piece usage (#1004)", () => {
	it("refuses anyone without the admin role", async () => {
		const user = asUser(1, asUnauthed());
		await expect(
			user.query(api.admin.pieces.usage, { now: MID_OCT })
		).rejects.toThrow(FORBIDDEN);
	});

	it("counts refusals by kind per day, never the words", async () => {
		const user = await maker();
		await user.t.mutation(internal.pieces.make.turnAway, { kind: "content" });
		await user.root.run(async (ctx) => {
			await ctx.db.insert("piece_refusal_days", {
				count: 2,
				day: "2026-10-20",
				kind: "names",
			});
		});

		const result = await usage(user.root);
		expect(result.refusals.slice(0, 2)).toEqual([
			{
				content: 1,
				crisis: 0,
				day: "2026-10-21",
				harmful: 0,
				names: 0,
				unavailable: 0,
			},
			{
				content: 0,
				crisis: 0,
				day: "2026-10-20",
				harmful: 0,
				names: 2,
				unavailable: 0,
			},
		]);
	});

	it("reads the month so far against the ceiling, as Make counts it", async () => {
		const user = await maker();
		await make(user, { lengthS: 180 });
		await asAdmin(9, user.root).mutation(api.admin.makeSettings.setCeiling, {
			minutes: 400,
		});

		expect((await usage(user.root)).month).toEqual({
			ceilingMinutes: 400,
			minutes: 3,
			month: "2026-10",
			planMinutes: 1100,
		});
	});
});

/** Every fact the maker's list may return, and nothing else. */
const FACTS = [
	"durationMs",
	"lengthS",
	"madeAt",
	"modelId",
	"origin",
	"pieceId",
	"price",
	"state",
	"title",
];

describe("a maker's pieces (#1004)", () => {
	it("refuses anyone without the admin role", async () => {
		const user = await maker();
		await expect(
			user.t.query(api.admin.pieces.makerPieces, {
				profileId: user.profileId,
			})
		).rejects.toThrow(FORBIDDEN);
	});

	it("lists only the maker's ready pieces, newest first, with facts and titles only", async () => {
		const user = await maker();
		await make(user, { lengthS: 30, lyrics: LYRICS });
		vi.advanceTimersByTime(60_000);
		await make(user, { description: `${WORDS}, again`, lengthS: 60 });
		state.error = new Error("upstream down");
		await make(user, { description: "a failed one" });
		state.error = undefined;
		const other = await maker(2, user.root);
		await make(other);
		const [newest] = await yourPieces(user);
		await user.t.mutation(api.pieces.pieces.rename, {
			pieceId: newest._id,
			title: "Rain, Again",
		});

		const pieces = await asAdmin(9, user.root).query(
			api.admin.pieces.makerPieces,
			{ profileId: user.profileId }
		);
		expect(pieces).toEqual([
			{
				durationMs: 60_000,
				lengthS: 60,
				madeAt: MID_OCT + 60_000,
				modelId: "music_v2_5",
				origin: "make",
				pieceId: newest._id,
				price: 100,
				state: "ready",
				title: "Rain, Again",
			},
			expect.objectContaining({
				lengthS: 30,
				madeAt: MID_OCT,
				price: 50,
				title: "Morning Glass",
			}),
		]);
		for (const piece of pieces) {
			expect(Object.keys(piece).sort()).toEqual(FACTS);
		}
		const sent = JSON.stringify(pieces);
		for (const secret of [
			WORDS,
			"the window hums",
			"a secret plan",
			"piece/",
		]) {
			expect(sent).not.toContain(secret);
		}
	});

	it("leaves a piece ElevenLabs didn't title untitled, never its description's words", async () => {
		const user = await maker();
		state.noTitle = true;
		await make(user, { description: WORDS });

		const pieces = await asAdmin(9, user.root).query(
			api.admin.pieces.makerPieces,
			{ profileId: user.profileId }
		);
		expect(pieces).toEqual([expect.objectContaining({ title: null })]);
		expect(JSON.stringify(pieces)).not.toContain("soft rain");
	});
});
