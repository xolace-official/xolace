// @vitest-environment edge-runtime
/**
 * Kindling's offer to make a piece (#1010), through `paths.getActive`,
 * `pieces.kindling.draft`, `pieces.make.generate` with a twig and the
 * fake music provider. Failure modes: the offer shows on a close match, a
 * support twig, after a flagged session or while Make is paused; a twig
 * gets a second piece; generating tends the twig; a failed piece's twig
 * stops offering, or a deleted one's offers again; the piece goes with
 * its kindling; the draft reads anything beyond the coded fields.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { KindlingAsk } from "../ai/pieces/draft";
import {
	cancelWelcome,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { yourPieces } from "../test/pieces.helpers";
import { FAKE_FAIL_MARKER } from "./fakeMusic";

const stub = vi.hoisted(() => ({
	asks: [] as unknown[],
	draft: "A slow, warm piano over a soft pad, unhurried and steady." as
		| string
		| null,
}));

vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: async () => {},
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: async (_ctx: unknown, _bytes: Uint8Array, opts: { key: string }) =>
			opts.key,
	},
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async () => ({ kind: "pass" }),
}));
vi.mock("../ai/pieces/drafting", () => ({
	draftKindlingDescription: async (ask: unknown) => {
		stub.asks.push(ask);
		return stub.draft;
	},
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => true));

// Wednesday 2026-10-21, noon UTC.
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const MUSIC = "music_topic_anxiety_relief";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("PIECES_FAKE_MUSIC", "1");
	stub.asks = [];
	stub.draft = "A slow, warm piano over a soft pad, unhurried and steady.";
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

async function maker(n = 1, root?: SeededUser["root"]) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	return user;
}

type Seed = {
	looseMatch?: boolean;
	looseScore?: number;
	safeguardLevel?: Doc<"emotional_metadata">["safeguardLevel"];
};

/** An active kindling: a music twig (loose unless told), a support twig and breathing. */
async function seedKindling(user: SeededUser, seed: Seed = {}) {
	const sessionId = await seedSession(user.root, user.profileId, {
		rawInput: "the words I typed tonight, which must never reach the draft",
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		granularLabel: "dread",
		intensity: 6,
		primaryEmotion: "anxiety",
		safeguardLevel: seed.safeguardLevel,
		secondaryEmotion: "tired",
		supportNeed: "light",
		temporalContext: "future_focused",
		thematicTags: ["work", "sleep"],
		userLanguageTags: ["a weight on my chest"],
	});
	return await user.root.run(async (ctx) => {
		const track = {
			active: true,
			durationSec: 120,
			key: "k",
			sha256: "s",
			sourceTags: ["piano"],
			tags: ["anxiety"],
			thumbKey: "t",
			thumbSha256: "ts",
		};
		await ctx.db.insert("audio_tracks", {
			...track,
			family: "music",
			slug: "quiet-keys",
			sound: {
				arc: "steady",
				beat: "none",
				energy: 2,
				heard: "A lone piano, slow and close.",
				instruments: ["piano"],
				valence: 3,
				vocals: "none",
			},
			title: "Quiet Keys",
			topic: MUSIC,
		});
		await ctx.db.insert("audio_tracks", {
			...track,
			family: "support",
			slug: "breathe-out",
			title: "Breathe Out",
			topic: "audio_topic_anxiety_relief",
		});
		const pathId = await ctx.db.insert("paths", {
			emotionalProfileId: user.profileId,
			generatedAt: Date.now(),
			model: "m",
			modelVersion: "v",
			sessionId,
			status: "active",
		});
		const step = (
			actionType: string,
			order: number,
			params: unknown,
			extra: Partial<Doc<"path_steps">> = {}
		) =>
			ctx.db.insert("path_steps", {
				actionType,
				order,
				params,
				pathId,
				state: "pending",
				why: "Because.",
				...extra,
			});
		const music = await step(
			MUSIC,
			1,
			{ slug: "quiet-keys" },
			seed.looseMatch === false
				? {}
				: {
						looseMatch: true,
						...(seed.looseScore !== undefined && {
							looseScore: seed.looseScore,
						}),
					}
		);
		const support = await step("audio_topic_anxiety_relief", 2, {
			slug: "breathe-out",
		});
		await step("breathing", 3, { exercise: "sit-with-this" });
		return { music, pathId, sessionId, support };
	});
}

const twigOf = async (user: SeededUser, id: Id<"path_steps">) => {
	const active = await user.t.query(api.paths.getActive, {
		withRead: true,
		withTry: true,
	});
	return active?.twigs.find((t) => t._id === id);
};

const generate = (
	user: SeededUser,
	twigId: Id<"path_steps">,
	description = "A slow, warm piano over a soft pad."
) =>
	user.t.action(api.pieces.make.generate, {
		description,
		lengthS: 60,
		price: 100,
		requestId: crypto.randomUUID(),
		twigId,
	});

const makeAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

/** Runs the making that is due now (the fake provider answers after its delay), and not the 7-day expiry. */
async function makeNow(user: SeededUser) {
	vi.advanceTimersByTime(0);
	await vi.runOnlyPendingTimersAsync();
	await user.root.finishInProgressScheduledFunctions();
}

describe("the offer on a Kindling twig (#1010)", () => {
	it("shows on a loose music twig only", async () => {
		const user = await maker();
		const { music, support } = await seedKindling(user);
		expect(await twigOf(user, music)).toMatchObject({ offer: true });
		expect((await twigOf(user, music))?.piece).toBeUndefined();
		expect((await twigOf(user, support))?.offer).toBeUndefined();
	});

	it("carries how close the best track came, for the offer's analytics (#1011)", async () => {
		const user = await maker();
		const { music } = await seedKindling(user, { looseScore: 0.29 });
		expect(await twigOf(user, music)).toMatchObject({
			offer: true,
			topScore: 0.29,
		});
		await generate(user, music);
		// Once a piece is on its way there's no offer, and no score.
		expect((await twigOf(user, music))?.topScore).toBeUndefined();
	});

	it("never on a close match", async () => {
		const user = await maker();
		const { music } = await seedKindling(user, { looseMatch: false });
		expect((await twigOf(user, music))?.offer).toBeUndefined();
	});

	it("never after a session the safeguard flagged, at any level", async () => {
		for (const level of ["gentle", "elevated", "crisis"] as const) {
			const user = await maker();
			const { music } = await seedKindling(user, { safeguardLevel: level });
			expect((await twigOf(user, music))?.offer).toBeUndefined();
		}
		const user = await maker();
		const { music } = await seedKindling(user, { safeguardLevel: "none" });
		expect((await twigOf(user, music))?.offer).toBe(true);
	});

	it("never while Make is paused", async () => {
		const user = await maker();
		const { music } = await seedKindling(user);
		await user.root.run((ctx) =>
			ctx.db.insert("piece_settings", {
				key: "make",
				on: false,
				updatedAt: Date.now(),
				updatedBy: "staff",
			})
		);
		expect((await twigOf(user, music))?.offer).toBeUndefined();
	});
});

describe("making the twig's piece (#1010)", () => {
	it("links the piece and the twig, and generating doesn't tend the twig", async () => {
		const user = await maker();
		const { music } = await seedKindling(user);
		const started = await generate(user, music);
		expect(started.outcome).toBe("started");
		if (started.outcome !== "started") {
			return;
		}
		const piece = await user.root.run((ctx) =>
			ctx.db.get("pieces", started.pieceId)
		);
		expect(piece).toMatchObject({ origin: "kindling", twigId: music });
		const twig = await twigOf(user, music);
		expect(twig).toMatchObject({
			piece: { _id: started.pieceId },
			state: "pending",
		});
		expect(twig?.offer).toBeUndefined();
		// The piece is made; the twig still waits to be played to the end.
		await makeAll(user);
		expect(await twigOf(user, music)).toMatchObject({
			piece: { _id: started.pieceId, state: "ready" },
			state: "pending",
		});
	});

	it("makes one piece per twig", async () => {
		const user = await maker();
		const { music } = await seedKindling(user);
		const first = await generate(user, music);
		await makeAll(user);
		const second = await generate(user, music);
		expect(second).toEqual(first);
		const pieces = await yourPieces(user);
		expect(pieces).toHaveLength(1);
	});

	it("won't link a twig its card doesn't offer on", async () => {
		const close = await maker(1);
		const { music: closeTwig } = await seedKindling(close, {
			looseMatch: false,
		});
		await expect(generate(close, closeTwig)).rejects.toThrow(/invalid_piece/);

		const flagged = await maker(2, close.root);
		const { music: flaggedTwig } = await seedKindling(flagged, {
			safeguardLevel: "gentle",
		});
		await expect(generate(flagged, flaggedTwig)).rejects.toThrow(
			/invalid_piece/
		);

		const tended = await maker(3, close.root);
		const { music: tendedTwig } = await seedKindling(tended);
		await tended.t.mutation(api.paths.completeStep, { stepId: tendedTwig });
		await expect(generate(tended, tendedTwig)).rejects.toThrow(/invalid_piece/);
		expect(
			await tended.t.action(api.pieces.kindling.draft, { stepId: tendedTwig })
		).toEqual({ outcome: "kept" });
	});

	it("answers a paused Make with paused, not a refusal", async () => {
		const user = await maker();
		const { music } = await seedKindling(user);
		await user.root.run((ctx) =>
			ctx.db.insert("piece_settings", {
				key: "make",
				on: false,
				updatedAt: Date.now(),
				updatedBy: "staff",
			})
		);
		expect(await generate(user, music)).toMatchObject({ outcome: "paused" });
	});

	it("won't link someone else's twig", async () => {
		const owner = await maker(1);
		const other = await maker(2, owner.root);
		const { music } = await seedKindling(owner);
		await expect(generate(other, music)).rejects.toThrow(/invalid_piece/);
	});

	it("after a failure the card offers again, with the maker's words", async () => {
		const user = await maker();
		const { music } = await seedKindling(user);
		const words = `Soft strings and rain ${FAKE_FAIL_MARKER}`;
		const started = await generate(user, music, words);
		await makeNow(user);
		expect(await twigOf(user, music)).toMatchObject({ offer: true });
		expect((await twigOf(user, music))?.piece).toBeUndefined();
		expect(
			await user.t.action(api.pieces.kindling.draft, { stepId: music })
		).toEqual({
			outcome: "again",
			words: { description: words, lengthS: 60 },
		});
		expect(stub.asks).toEqual([]);
		// Clearing the failed card keeps the offer.
		if (started.outcome === "started") {
			await user.t.mutation(api.pieces.pieces.dismiss, {
				pieceId: started.pieceId,
			});
		}
		expect(await twigOf(user, music)).toMatchObject({ offer: true });
		expect(
			(await user.root.run((ctx) => ctx.db.get("path_steps", music)))?.pieceId
		).toBeUndefined();
	});

	it("deleting the piece leaves the twig on its track, offering nothing again", async () => {
		const user = await maker();
		const { music } = await seedKindling(user);
		const started = await generate(user, music);
		await makeAll(user);
		if (started.outcome === "started") {
			await user.t.mutation(api.pieces.pieces.remove, {
				pieceId: started.pieceId,
			});
		}
		const twig = await twigOf(user, music);
		expect(twig?.offer).toBeUndefined();
		expect(twig?.piece).toBeUndefined();
		expect(twig?.params).toEqual({ slug: "quiet-keys" });
		// Nor will the server make it another, from a composer left open.
		await expect(generate(user, music)).rejects.toThrow(/invalid_piece/);
	});

	it("the piece outlives the kindling and its session", async () => {
		const user = await maker();
		const { music, pathId, sessionId } = await seedKindling(user);
		await generate(user, music);
		await makeAll(user);
		await user.root.run(async (ctx) => {
			await ctx.db.delete("path_steps", music);
			await ctx.db.delete("paths", pathId);
			await ctx.db.delete("sessions", sessionId);
		});
		expect(await yourPieces(user)).toEqual([
			expect.objectContaining({ state: "ready" }),
		]);
	});
});

describe("the draft the composer opens with (#1010)", () => {
	it("is written from the coded fields only", async () => {
		const user = await maker();
		const { music } = await seedKindling(user);
		expect(
			await user.t.action(api.pieces.kindling.draft, { stepId: music })
		).toEqual({ outcome: "drafted", text: stub.draft });
		const expected: KindlingAsk = {
			granularLabel: "dread",
			intensity: 6,
			primaryEmotion: "anxiety",
			secondaryEmotion: "tired",
			thematicTags: ["work", "sleep"],
			topic: "Anxiety relief",
			trackStyle: {
				arc: "steady",
				beat: "none",
				energy: 2,
				instruments: ["piano"],
				valence: 3,
			},
		};
		expect(stub.asks).toEqual([expected]);
		const sent = JSON.stringify(stub.asks);
		for (const secret of [
			"a weight on my chest",
			"future_focused",
			"the words I typed tonight",
		]) {
			expect(sent).not.toContain(secret);
		}
	});

	it("opens blank when the model doesn't answer, or the twig has no offer", async () => {
		const user = await maker();
		const { music, support } = await seedKindling(user);
		stub.draft = null;
		expect(
			await user.t.action(api.pieces.kindling.draft, { stepId: music })
		).toEqual({ outcome: "kept" });
		expect(
			await user.t.action(api.pieces.kindling.draft, { stepId: support })
		).toEqual({ outcome: "kept" });
		expect(stub.asks).toHaveLength(1);
	});

	it("drafts nothing for someone else's twig", async () => {
		const owner = await maker(1);
		const other = await maker(2, owner.root);
		const { music } = await seedKindling(owner);
		expect(
			await other.t.action(api.pieces.kindling.draft, { stepId: music })
		).toEqual({ outcome: "kept" });
		expect(stub.asks).toEqual([]);
	});
});

describe("tending a music twig with a piece (#1010)", () => {
	it("completeStep takes what tended it", async () => {
		const user = await maker();
		const { music } = await seedKindling(user);
		await user.t.mutation(api.paths.completeStep, {
			by: "piece",
			stepId: music,
		});
		expect((await twigOf(user, music))?.state).toBe("done");
	});
});
