// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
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
const RAW_TEXT = "another week of shipping and nobody said anything";

const stub = vi.hoisted(() => ({
	articulator: "" as string | Error,
	cache: {} as { moderation?: unknown; classification?: unknown },
	limit: { ok: true } as { ok: boolean; retryAfter?: number },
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
	...anthropicMock(() => stub.articulator),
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

describe("an entry the classifier wouldn't read", () => {
	const REFUSAL = "I'm not able to classify this. Please reach out for help.";
	const CALM = { "self-harm": 0.02, "self-harm/intent": 0.01 };
	const CRISIS = { "self-harm": 0.88, "self-harm/intent": 0.81 };

	const refuse = async (user: SeededUser) => {
		stub.articulator = REFUSAL;
		stub.cache.classification = await user.root
			.action(internal.ai.cachedActions.classifierAction, {
				systemPrompt: "Classify.",
				userPrompt: RAW_TEXT,
			})
			.catch((error: unknown) => error);
		stub.articulator = MIRROR;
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

	it("keeps a crisis a crisis when a Say more can't be read", async () => {
		const { user, sessionId } = await seedPipeline();
		stub.cache.moderation = moderationResult({ categoryScores: CRISIS });
		await run(user, sessionId);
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
		stub.cache = {
			classification: new Error("529 overloaded_error"),
			moderation: new Error("Moderation API returned 503"),
		};

		await user.root.action(internal.ai.clarify.handleClarification, {
			additionalRawText: "and nobody would notice",
			sessionId,
			turnNumber: 1,
		});

		expect(await readSession(user, sessionId)).toMatchObject({
			safeguardLevel: "crisis",
			state: "mirror_delivered",
		});
		expect(await readMetadata(user, sessionId)).toMatchObject({
			riskFlag: true,
			safeguardLevel: "crisis",
		});
	});
});
