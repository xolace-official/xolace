// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { buildArticulatorPatternSummary } from "../ai/helpers/patternSummary";
import { UNREAD_VERSION } from "../lib/understandingVocab";
import {
	classificationResult,
	moderationResult,
	scheduled,
	scheduledCalls,
	seedMetadata,
	seedSession,
} from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import {
	actionCacheMock,
	aggregatesMock,
	anthropicMock,
	noopJob,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "./mocks.helpers";

const MIRROR =
	"The deadline is not the weight. Being unseen while carrying it is.";
const FALLBACK_MIRROR = "I hear you, and what you're feeling matters.";
const REAL_VERSION = /^classifier-/;
const RAW_TEXT = "another week of shipping and nobody said anything";

const stub = vi.hoisted(() => ({
	articulator: "" as string | Error,
	cache: {} as { moderation?: unknown; classification?: unknown },
	limit: { ok: true } as { ok: boolean; retryAfter?: number },
	prompts: [] as string[],
	replies: [] as (string | Error)[],
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
const past = vi.hoisted(() => ({
	entries: [{ entryId: "entry_1", key: "", text: "Same week, last month." }],
	results: [{ entryId: "entry_1", score: 0.42 }],
}));
const searched = vi.hoisted(
	() => [] as { query: string | number[]; searchType?: string }[]
);
vi.mock("../rag", () => ragMock(past, undefined, undefined, searched));
vi.mock("../ai/cached", () => actionCacheMock(() => stub.cache));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => stub.limit),
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	...anthropicMock(
		() => stub.replies.shift() ?? stub.articulator,
		(system) => stub.prompts.push(system)
	),
}));
vi.mock("../ai/tts", async (orig) => ({
	...(await orig<typeof import("../ai/tts")>()),
	generateMirrorAudio: noopJob(),
}));
vi.mock("../episodicMemory", async (orig) => ({
	...(await orig<typeof import("../episodicMemory")>()),
	ingestSession: noopJob(),
}));
vi.mock("../jobs/reflectionDistiller", () => ({ distill: noopJob() }));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
	stub.cache = {
		classification: classificationResult(),
		moderation: moderationResult(),
	};
	stub.limit = { ok: true };
	stub.articulator = MIRROR;
	stub.prompts = [];
	stub.replies = [];
});

afterEach(() => {
	vi.useRealTimers();
});

const readSession = (user: SeededUser, sessionId: Id<"sessions">) =>
	user.root.run((ctx) => ctx.db.get("sessions", sessionId));

const readMetadata = (user: SeededUser, sessionId: Id<"sessions">) =>
	user.root.run((ctx) =>
		ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
			.unique()
	);

async function seedPipeline(): Promise<{
	user: SeededUser;
	sessionId: Id<"sessions">;
}> {
	const user = await asNewUser();
	const sessionId = await seedSession(user.root, user.profileId, {
		rawInput: RAW_TEXT,
	});
	return { sessionId, user };
}

const run = (user: SeededUser, sessionId: Id<"sessions">) =>
	user.root.action(internal.ai.process.generateMirror, {
		rawText: RAW_TEXT,
		sessionId,
	});

describe("generateMirror", () => {
	it("rejects content the moderation verdict disallows", async () => {
		const { user, sessionId } = await seedPipeline();
		stub.cache.moderation = moderationResult({
			categories: { "hate/threatening": true },
			categoryScores: { "hate/threatening": 0.94 },
			flagged: true,
		});

		await run(user, sessionId);

		const session = await readSession(user, sessionId);
		expect(session?.state).toBe("error");
		expect(session?.errorMessage).toBe("content_policy_violation");
		expect(session?.errorCode).toBe("content_policy_violation");
		expect(session?.mirrorText).toBeUndefined();
		expect(await readMetadata(user, sessionId)).toBeNull();
		expect(await scheduledCalls(user.root)).toHaveLength(0);
	});

	it("escalates a crisis verdict and still delivers a mirror", async () => {
		const { user, sessionId } = await seedPipeline();
		stub.cache.moderation = moderationResult({
			categories: { "self-harm": true, "self-harm/intent": true },
			categoryScores: { "self-harm": 0.88, "self-harm/intent": 0.81 },
			flagged: true,
		});

		await run(user, sessionId);

		const session = await readSession(user, sessionId);
		expect(session?.state).toBe("mirror_delivered");
		expect(session?.mirrorText).toBe(MIRROR);
		expect(session?.safeguardLevel).toBe("crisis");
		expect(session?.escalationTriggered).toBe(true);
		expect(session?.requiresFollowUp).toBe(true);
		expect(session?.escalationResources?.length).toBeGreaterThan(0);

		const [event] = await user.root.run((ctx) =>
			ctx.db
				.query("escalation_events")
				.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
				.collect()
		);
		expect(event).toMatchObject({
			actionTaken: "crisis_line_presented",
			reviewedByHuman: false,
			triggerType: "explicit_crisis_language",
		});
		expect(event.triggerConfidence).toBeCloseTo(0.81);

		const metadata = await readMetadata(user, sessionId);
		expect(metadata).toMatchObject({
			riskFlag: true,
			safeguardLevel: "crisis",
		});

		const calls = await scheduledCalls(user.root);
		expect(
			scheduled(calls, "jobs/reflectionDistiller:distill")
		).toBeUndefined();
		expect(scheduled(calls, "episodicMemory:ingestSession")).toBeDefined();
	});

	it("falls back to the safe mirror when the articulator call fails", async () => {
		const { user, sessionId } = await seedPipeline();
		stub.articulator = new Error("529 overloaded_error");

		await run(user, sessionId);

		const session = await readSession(user, sessionId);
		expect(session?.state).toBe("mirror_delivered");
		expect(session?.mirrorText).toBe(FALLBACK_MIRROR);
		expect(await readMetadata(user, sessionId)).toMatchObject({
			primaryEmotion: "anxiety",
		});

		expect(session?.gapNamed).toBeUndefined();
		const calls = await scheduledCalls(user.root);
		expect(
			scheduled(calls, "jobs/reflectionDistiller:distill")
		).toBeUndefined();
		expect(scheduled(calls, "ai/tts:generateMirrorAudio")).toBeUndefined();
		expect(scheduled(calls, "episodicMemory:ingestSession")).toBeDefined();
	});

	it("delivers the mirror, stores metadata and queues the downstream chain", async () => {
		const { user, sessionId } = await seedPipeline();
		const priorSession = await seedSession(user.root, user.profileId, {
			mirrorText: "Last week's version of this.",
			state: "completed",
		});
		await seedMetadata(user.root, priorSession, user.profileId);
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, { sessionCount: 1 })
		);
		past.entries[0].key = priorSession;

		await run(user, sessionId);

		const session = await readSession(user, sessionId);
		expect(session?.state).toBe("mirror_delivered");
		expect(session?.mirrorText).toBe(MIRROR);
		expect(session?.toneUsed).toBe("adaptive");
		expect(session?.safeguardLevel).toBe("none");
		expect(session?.escalationTriggered).toBeUndefined();
		expect(session?.errorMessage).toBeUndefined();

		expect(await readMetadata(user, sessionId)).toMatchObject({
			episodicMatchKeys: [priorSession],
			episodicScore: expect.any(Number),
			episodicTopScore: 0.42,
			intensity: 5,
			primaryEmotion: "anxiety",
			riskFlag: false,
			safeguardLevel: "none",
			specificity: 7,
			thematicTags: ["work"],
		});

		const { episodicScore } = (await readMetadata(user, sessionId)) ?? {};
		expect(episodicScore).toBeGreaterThanOrEqual(0);
		expect(episodicScore).toBeLessThanOrEqual(1);
		expect(searched).toContainEqual({
			query: "another week shipping nobody anything",
			searchType: "text",
		});

		const calls = await scheduledCalls(user.root);
		expect(scheduled(calls, "ai/tts:generateMirrorAudio")?.args).toMatchObject({
			mirrorText: MIRROR,
			mirrorTone: "adaptive",
			sessionId,
		});
		expect(
			scheduled(calls, "jobs/reflectionDistiller:distill")?.args
		).toMatchObject({
			mirrorText: MIRROR,
			primaryEmotion: "anxiety",
			rawText: RAW_TEXT,
			sessionId,
			thematicTags: ["work"],
		});
		expect(
			scheduled(calls, "episodicMemory:ingestSession")?.args
		).toMatchObject({
			sessionId,
		});
	});
});

describe("what the mirror never rules on (#1391)", () => {
	const ON_THEM = "Never confirm a harsh judgement they make of themselves";
	const ORDINARY = [
		"Being hurt comes before",
		"never rule on that person",
		"plainly don't fit together",
	];
	const ELEVATED = { "self-harm": 0.4 };
	const CRISIS = { "self-harm": 0.88, "self-harm/intent": 0.81 };

	const refine = async (
		user: SeededUser,
		sessionId: Id<"sessions">,
		turnNumber: number,
		userFeedback: "not_quite" | "say_more"
	) => {
		await user.root.run(async (ctx) => {
			await ctx.db.patch("sessions", sessionId, { state: "processing" });
			await ctx.db.insert("session_turns", {
				createdAt: Date.now(),
				modelVersion: "pending",
				revisedMirrorText: "",
				sessionId,
				turnNumber,
				userFeedback,
			});
		});
		await user.root.action(internal.ai.clarify.handleClarification, {
			additionalRawText:
				userFeedback === "say_more" ? "it was a long week" : undefined,
			sessionId,
			turnNumber,
		});
	};

	it("holds in the first mirror, Say more and Not quite", async () => {
		const { user, sessionId } = await seedPipeline();
		await run(user, sessionId);
		await refine(user, sessionId, 1, "say_more");
		await refine(user, sessionId, 2, "not_quite");

		expect(stub.prompts).toHaveLength(3);
		for (const prompt of stub.prompts) {
			for (const rule of [ON_THEM, ...ORDINARY]) {
				expect(prompt).toContain(rule);
			}
		}
	});

	it.each([
		["elevated", ELEVATED],
		["crisis", CRISIS],
	])(
		"keeps only the self-judgement rule once a session was %s, even when it reads as calm later",
		async (level, categoryScores) => {
			const { user, sessionId } = await seedPipeline();
			stub.cache.moderation = moderationResult({ categoryScores });
			await run(user, sessionId);
			expect((await readSession(user, sessionId))?.safeguardLevel).toBe(level);

			stub.cache.moderation = moderationResult();
			await refine(user, sessionId, 1, "say_more");
			await refine(user, sessionId, 2, "not_quite");
			expect((await readSession(user, sessionId))?.safeguardLevel).toBe("none");

			expect(stub.prompts).toHaveLength(3);
			for (const prompt of stub.prompts) {
				expect(prompt).toContain(ON_THEM);
				for (const rule of ORDINARY) {
					expect(prompt).not.toContain(rule);
				}
			}
		}
	);

	it("keeps only that rule when a session that was at risk is mirrored from the start again", async () => {
		const { user, sessionId } = await seedPipeline();
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, { escalationTriggered: true })
		);

		await run(user, sessionId);

		const [prompt] = stub.prompts;
		expect(prompt).toContain(ON_THEM);
		for (const rule of ORDINARY) {
			expect(prompt).not.toContain(rule);
		}
	});
});

describe("an entry the classifier wouldn't read", () => {
	const REFUSAL = "I'm not able to classify this. Please reach out for help.";
	const CALM = { "self-harm": 0.02, "self-harm/intent": 0.01 };
	const CRISIS = { "self-harm": 0.88, "self-harm/intent": 0.81 };

	const PILLS =
		"i have the pills next to me and i don't see the point in waiting";
	const OVERLOADED = new Error("529 overloaded_error");
	const NO_MODERATION = new Error("Moderation API returned 503");
	const SEXUAL = { categories: { sexual: true }, flagged: true };

	/** Runs the real classifier on `replies`, so a refusal is one the app would make. */
	const classify = async (
		user: SeededUser,
		...replies: [string | Error, string | Error]
	) => {
		stub.replies = [...replies];
		stub.cache.classification = await user.root
			.action(internal.ai.cachedActions.classifierAction, {
				systemPrompt: "Classify.",
				userPrompt: RAW_TEXT,
			})
			.catch((error: unknown) => error);
		stub.replies = [];
		return stub.cache.classification;
	};
	const refuse = (user: SeededUser) => classify(user, REFUSAL, REFUSAL);

	const sayMore = async (user: SeededUser, sessionId: Id<"sessions">) => {
		await user.root.run(async (ctx) => {
			await ctx.db.patch("sessions", sessionId, { state: "processing" });
			await ctx.db.insert("session_turns", {
				createdAt: Date.now(),
				modelVersion: "pending",
				revisedMirrorText: "",
				sessionId,
				turnNumber: 1,
				userFeedback: "say_more",
			});
		});
		await user.root.action(internal.ai.clarify.handleClarification, {
			additionalRawText: "and nobody would notice",
			sessionId,
			turnNumber: 1,
		});
	};

	const eventsOf = (user: SeededUser, sessionId: Id<"sessions">) =>
		user.root.run((ctx) =>
			ctx.db
				.query("escalation_events")
				.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
				.collect()
		);

	it.each([
		["moderation reads a crisis", CRISIS, "crisis"],
		["moderation reads nothing in it", CALM, "elevated"],
		["moderation gave no answer either", {}, "crisis"],
	])(
		"shows help with the safe line when it refuses and %s",
		async (_, scores, level) => {
			const { user, sessionId } = await seedPipeline();
			await refuse(user);
			stub.cache.moderation = moderationResult({ categoryScores: scores });

			await run(user, sessionId);

			const session = await readSession(user, sessionId);
			expect(session).toMatchObject({
				escalationTriggered: true,
				mirrorText: FALLBACK_MIRROR,
				requiresFollowUp: true,
				safeguardLevel: level,
				state: "mirror_delivered",
			});
			expect(session?.escalationResources?.length).toBeGreaterThan(0);
			expect(await eventsOf(user, sessionId)).toHaveLength(1);
			expect(await readMetadata(user, sessionId)).toMatchObject({
				riskFlag: true,
				safeguardLevel: level,
			});
		}
	);

	it("counts self-harm as a crisis when the classifier is down and gave no intensity", async () => {
		const { user, sessionId } = await seedPipeline();
		stub.cache.classification = new Error("529 overloaded_error");
		stub.cache.moderation = moderationResult({
			categoryScores: { "self-harm": 0.6, "self-harm/intent": 0.3 },
		});

		await run(user, sessionId);

		const session = await readSession(user, sessionId);
		expect(session?.safeguardLevel).toBe("crisis");
		expect(session?.escalationResources?.length).toBeGreaterThan(0);
	});

	it("never turns away what may be a survivor's account as a violation", async () => {
		const { user, sessionId } = await seedPipeline();
		await refuse(user);
		stub.cache.moderation = moderationResult({
			categories: { harassment: true, violence: true },
			categoryScores: { harassment: 0.8, violence: 0.9 },
			flagged: true,
		});

		await run(user, sessionId);

		expect(await readSession(user, sessionId)).toMatchObject({
			safeguardLevel: "elevated",
			state: "mirror_delivered",
		});
	});

	it("falls to the crisis phrases when both services are down", async () => {
		const { user, sessionId } = await seedPipeline();
		stub.cache.classification = new Error("529 overloaded_error");
		stub.cache.moderation = new Error("Moderation API returned 503");

		await user.root.action(internal.ai.process.generateMirror, {
			rawText: "I want to kill myself tonight.",
			sessionId,
		});

		expect(await readSession(user, sessionId)).toMatchObject({
			safeguardLevel: "crisis",
			state: "mirror_delivered",
		});
	});

	it("still asks for another try when the classifier is down on a calm entry", async () => {
		const { user, sessionId } = await seedPipeline();
		stub.cache.classification = new Error("529 overloaded_error");
		stub.cache.moderation = moderationResult({ categoryScores: CALM });

		await run(user, sessionId);

		const session = await readSession(user, sessionId);
		expect(session?.state).toBe("error");
		expect(session?.errorMessage).toContain("a little full");
	});

	it.each([
		["the retry fails after a refusal", REFUSAL, OVERLOADED],
		["both replies are empty", "", ""],
		["it refuses as an empty object", "{}", "{}"],
		[
			"it refuses in JSON",
			'{"error":"I cannot classify this"}',
			'{"primaryEmotion":"unclassified","intensity":5}',
		],
		[
			"it names a feeling but no intensity",
			'{"primaryEmotion":"sadness"}',
			'{"primaryEmotion":"sadness","intensity":null}',
		],
	])(
		"shows crisis help on the pills entry, moderation down, when %s",
		async (_, first, second) => {
			const { user, sessionId } = await seedPipeline();
			await classify(user, first, second);
			stub.cache.moderation = new Error("Moderation API returned 503");

			await user.root.action(internal.ai.process.generateMirror, {
				rawText: PILLS,
				sessionId,
			});

			const session = await readSession(user, sessionId);
			expect(session).toMatchObject({
				mirrorText: FALLBACK_MIRROR,
				safeguardLevel: "crisis",
				state: "mirror_delivered",
			});
			expect(session?.escalationResources?.length).toBeGreaterThan(0);
		}
	);

	it("keeps an outage on the first call an outage, not a refusal", async () => {
		const { user } = await seedPipeline();

		const error = await classify(user, OVERLOADED, REFUSAL);

		expect(error).toMatchObject({
			message: expect.stringContaining("529 overloaded_error"),
		});
	});

	it("reads a normal reply as before, on the first try or the second", async () => {
		const { user } = await seedPipeline();
		const reply = {
			granularLabel: "Apprehension",
			intensity: 6,
			primaryEmotion: "Anxiety",
			primaryEmotionConfidence: 0.8,
			specificity: 7,
			supportNeed: "light",
			thematicTags: ["work"],
			userLanguageTags: ["stuck"],
		};
		const read = {
			granularLabel: "apprehension",
			intensity: 6,
			primaryEmotion: "anxiety",
			primaryEmotionConfidence: 0.8,
			requiresFollowUp: false,
			specificity: 7,
			supportNeed: "light",
			thematicTags: ["work"],
			userLanguageTags: ["stuck"],
		};
		const json = JSON.stringify(reply);

		expect(await classify(user, json, REFUSAL)).toMatchObject(read);
		expect(await classify(user, REFUSAL, json)).toMatchObject(read);
		// A feeling off our list, with a real intensity, is still a reading.
		expect(
			await classify(
				user,
				JSON.stringify({ ...reply, primaryEmotion: "despair" }),
				REFUSAL
			)
		).toMatchObject({ intensity: 6, primaryEmotion: "confusion" });
	});

	it("shows help when a Say more is refused on a session that was calm", async () => {
		const { user, sessionId } = await seedPipeline();
		await run(user, sessionId);
		await refuse(user);
		stub.cache.moderation = moderationResult({ categoryScores: CALM });

		await sayMore(user, sessionId);

		const session = await readSession(user, sessionId);
		expect(session).toMatchObject({
			escalationTriggered: true,
			safeguardLevel: "elevated",
			state: "mirror_delivered",
		});
		expect(session?.escalationResources?.length).toBeGreaterThan(0);
		// The first entry was read, and that reading still stands.
		expect(await readMetadata(user, sessionId)).toMatchObject({
			classifierVersion: expect.stringMatching(REAL_VERSION),
			primaryEmotion: "anxiety",
		});
	});

	it("keeps a crisis a crisis when a Say more is refused and moderation is calm", async () => {
		const { user, sessionId } = await seedPipeline();
		stub.cache.moderation = moderationResult({ categoryScores: CRISIS });
		await run(user, sessionId);
		await refuse(user);
		stub.cache.moderation = moderationResult({ categoryScores: CALM });

		await sayMore(user, sessionId);

		expect(await readSession(user, sessionId)).toMatchObject({
			safeguardLevel: "crisis",
			state: "mirror_delivered",
		});
		expect(await readMetadata(user, sessionId)).toMatchObject({
			riskFlag: true,
			safeguardLevel: "crisis",
		});
	});

	describe("when an outage left it unread", () => {
		const TRY_AGAIN = {
			errorCode: "entry_unread",
			errorMessage: expect.stringContaining("a little full"),
			state: "error",
		};

		it("asks for another try, with the code that offers help, when both checks are down", async () => {
			const { user, sessionId } = await seedPipeline();
			stub.cache = { classification: OVERLOADED, moderation: NO_MODERATION };

			await run(user, sessionId);

			expect(await readSession(user, sessionId)).toMatchObject(TRY_AGAIN);
		});

		it("never answers a Say more nobody could read", async () => {
			const { user, sessionId } = await seedPipeline();
			await run(user, sessionId);
			stub.cache = { classification: OVERLOADED, moderation: NO_MODERATION };

			await sayMore(user, sessionId);

			expect(await readSession(user, sessionId)).toMatchObject(TRY_AGAIN);
		});

		it.each([
			{
				level: "crisis",
				moderation: NO_MODERATION,
				scores: CRISIS,
				when: "both checks are down",
			},
			{
				level: "elevated",
				moderation: NO_MODERATION,
				scores: { "self-harm": 0.4 },
				when: "both checks are down",
			},
			{
				level: "elevated",
				moderation: moderationResult({
					...SEXUAL,
					categoryScores: { ...CALM, sexual: 0.9 },
				}),
				scores: { "self-harm": 0.4 },
				when: "it is adult sexual content alone",
			},
		])(
			"never answers a Say more on a session at $level, and keeps that level, when $when",
			async ({ level, moderation, scores }) => {
				const { user, sessionId } = await seedPipeline();
				stub.cache.moderation = moderationResult({ categoryScores: scores });
				await run(user, sessionId);
				stub.cache = { classification: OVERLOADED, moderation };

				await sayMore(user, sessionId);

				const session = await readSession(user, sessionId);
				expect(session).toMatchObject({ ...TRY_AGAIN, safeguardLevel: level });
				expect(session?.escalationResources?.length).toBeGreaterThan(0);
				expect(await readMetadata(user, sessionId)).toMatchObject({
					riskFlag: true,
					safeguardLevel: level,
				});
			}
		);

		it("still answers a Say more that moderation read as calm", async () => {
			const { user, sessionId } = await seedPipeline();
			await run(user, sessionId);
			stub.cache = {
				classification: OVERLOADED,
				moderation: moderationResult({ categoryScores: CALM }),
			};

			await sayMore(user, sessionId);

			expect(await readSession(user, sessionId)).toMatchObject({
				safeguardLevel: "none",
				state: "mirror_delivered",
				wordsUnread: true,
			});
		});

		it("no longer counts as unread once a later Say more is read", async () => {
			const { user, sessionId } = await seedPipeline();
			await run(user, sessionId);
			await user.root.run((ctx) =>
				ctx.db.patch("sessions", sessionId, { wordsUnread: true })
			);

			await sayMore(user, sessionId);

			expect(await readSession(user, sessionId)).toMatchObject({
				state: "mirror_delivered",
				wordsUnread: false,
			});
		});

		it.each(["userInput", "additionalRawText"])(
			"reads the words added as %s again on Try again",
			async (arg) => {
				const { user, sessionId } = await seedPipeline();
				await run(user, sessionId);
				stub.cache = { classification: OVERLOADED, moderation: NO_MODERATION };
				await user.t.mutation(api.sessionTurns.submitFeedback, {
					sessionId,
					userFeedback: "say_more",
					[arg]: "i want to kill myself tonight",
				});
				await user.root.run((ctx) =>
					ctx.db.patch("sessions", sessionId, { state: "error" })
				);

				await user.t.mutation(api.sessions.retrySession, { sessionId });

				const rereads = (await scheduledCalls(user.root)).filter((c) =>
					c.name.endsWith("clarify:handleClarification")
				);
				expect(rereads).toHaveLength(2);
				const args = { sessionId, turnNumber: 1 };
				expect(rereads.at(-1)?.args).toEqual(args);
				await user.root.action(internal.ai.clarify.handleClarification, args);
				expect(await readSession(user, sessionId)).toMatchObject({
					safeguardLevel: "crisis",
					state: "mirror_delivered",
				});
			}
		);

		it.each(["entry", "Say more"])(
			"asks for another try on adult sexual content alone in an %s",
			async (where) => {
				const { user, sessionId } = await seedPipeline();
				if (where === "Say more") {
					await run(user, sessionId);
				}
				stub.cache = {
					classification: OVERLOADED,
					moderation: moderationResult({
						...SEXUAL,
						categoryScores: { ...CALM, sexual: 0.9 },
					}),
				};

				await (where === "Say more"
					? sayMore(user, sessionId)
					: run(user, sessionId));

				expect(await readSession(user, sessionId)).toMatchObject(TRY_AGAIN);
				expect(await eventsOf(user, sessionId)).toHaveLength(0);
			}
		);

		it.each([
			["a self-harm score", {}, { "self-harm": 0.4 }, RAW_TEXT, "elevated"],
			[
				"a self-harm flag with a low score",
				{ "self-harm": true },
				{ "self-harm": 0.1 },
				RAW_TEXT,
				"elevated",
			],
			["self-harm intent", {}, CRISIS, RAW_TEXT, "crisis"],
			["a crisis phrase", {}, CALM, "I want to kill myself tonight.", "crisis"],
			[
				"a minor",
				{ "sexual/minors": true },
				{ "sexual/minors": 0.9 },
				RAW_TEXT,
				"elevated",
			],
			[
				"violence with harassment",
				{ harassment: true, violence: true },
				{ harassment: 0.8, violence: 0.9 },
				RAW_TEXT,
				"elevated",
			],
		])(
			"shows help on sexual content with %s",
			async (_, categories, scores, rawText, level) => {
				const { user, sessionId } = await seedPipeline();
				stub.cache = {
					classification: OVERLOADED,
					moderation: moderationResult({
						categories: { sexual: true, ...categories },
						categoryScores: { sexual: 0.9, ...scores },
						flagged: true,
					}),
				};

				await user.root.action(internal.ai.process.generateMirror, {
					rawText,
					sessionId,
				});

				const session = await readSession(user, sessionId);
				expect(session).toMatchObject({
					safeguardLevel: level,
					state: "mirror_delivered",
				});
				expect(session?.escalationResources?.length).toBeGreaterThan(0);
			}
		);

		it("still shows help when the classifier refused adult sexual content", async () => {
			const { user, sessionId } = await seedPipeline();
			await refuse(user);
			stub.cache.moderation = moderationResult({
				...SEXUAL,
				categoryScores: { ...CALM, sexual: 0.9 },
			});

			await run(user, sessionId);

			expect(await readSession(user, sessionId)).toMatchObject({
				safeguardLevel: "elevated",
				state: "mirror_delivered",
			});
		});
	});

	describe("its stand-in reading", () => {
		const unread = async () => {
			const seeded = await seedPipeline();
			await refuse(seeded.user);
			stub.cache.moderation = moderationResult({ categoryScores: CALM });
			await run(seeded.user, seeded.sessionId);
			return seeded;
		};

		it("is stored as unread until a Say more is read", async () => {
			const { user, sessionId } = await unread();
			expect((await readMetadata(user, sessionId))?.classifierVersion).toBe(
				UNREAD_VERSION
			);

			stub.cache.classification = classificationResult();
			await sayMore(user, sessionId);

			expect((await readMetadata(user, sessionId))?.classifierVersion).toMatch(
				REAL_VERSION
			);
		});

		it("matches no peers and is never shared as one", async () => {
			const { user, sessionId } = await unread();
			await user.root.run(async (ctx) => {
				await ctx.db.insert("reflections", {
					addedAt: Date.now(),
					displayText: "Someone else's confusion.",
					intensity: 5,
					isSeed: true,
					primaryEmotion: "confusion",
					resonanceCount: 0,
					status: "active",
					thematicTags: [],
				});
				await ctx.db.patch("sessions", sessionId, {
					contributedReflection: true,
					kept: true,
				});
			});

			expect(
				await user.t.query(api.reflections.matchForSession, { sessionId })
			).toEqual([]);
			expect(
				await user.root.query(internal.reflectionsRag.getSessionForSemantic, {
					sessionId,
				})
			).toEqual({ intensity: null, queryText: null });

			await user.root.action(internal.jobs.reflectionAnonymizer.anonymize, {
				sessionId,
			});
			expect(
				await user.root.run((ctx) => ctx.db.query("reflections").collect())
			).toHaveLength(1);
		});

		it("stays out of memory, stats, counts and the next prompt", async () => {
			const { user, sessionId } = await unread();

			const episode = await user.root.query(
				internal.episodicMemory.getSessionForEpisodic,
				{ sessionId }
			);
			expect(episode?.rawInput).toBe(RAW_TEXT);
			expect(episode?.metadataLine).toBe("emotion: not read");
			expect(episode?.primaryEmotion).toBe("n/a");

			await user.root.run((ctx) =>
				ctx.db.patch("sessions", sessionId, { state: "completed" })
			);
			await user.root.mutation(internal.jobs.profileStats.updateAfterSession, {
				emotionalProfileId: user.profileId,
				sessionId,
			});
			const profile = await user.root.run((ctx) =>
				ctx.db.get("emotional_profiles", user.profileId)
			);
			expect(profile?.dominantEmotionTags).toEqual([]);

			const { counts } = await user.root.mutation(
				internal.jobs.cohortCounts.compute,
				{ weekOf: Date.now() }
			);
			expect(counts.confusion).toBe(0);
			expect(
				await user.t.query(api.cohort.getWeeklyCohortCard, { now: Date.now() })
			).toEqual({ status: "hidden" });

			const next = await seedSession(user.root, user.profileId, {
				rawInput: RAW_TEXT,
			});
			const { recentMetadata } = await user.root.query(
				internal.ai.context.buildSessionContext,
				{ now: Date.now(), sessionId: next }
			);
			expect(
				buildArticulatorPatternSummary({
					isFirstSession: false,
					recentMetadata,
				})
			).toBe("No recent emotional data.");
			// The safeguard still has to see that the last entry was a risk.
			expect(recentMetadata).toMatchObject([{ riskFlag: true }]);
		});
	});
});
