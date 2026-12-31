// @vitest-environment edge-runtime
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ModerationResult } from "../ai/providers/moderation";
import { REREAD_MS } from "../ai/readEntry";
import { classifierDeclined } from "../ai/unread";
import { OPENING_MAX_CHARS, type Opening } from "../sessions/opening";
import {
	moderationResult,
	scheduled,
	scheduledCalls,
	seedSession,
} from "./fixtures.helpers";
import { asNewUser, makeIdentity, type SeededUser } from "./harness.helpers";
import {
	aggregatesMock,
	noopJob,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "./mocks.helpers";
import { must } from "./must.helpers";

const MIRROR =
	"Your dad, mostly. He takes up more of the week than you let on.";
const WROTE = "my dad, mostly";
const QUESTION: Opening = {
	kind: "question",
	ref: "event123",
	source: "monthly",
	text: "Who in your family is hardest to grieve?",
};
const LINE: Opening = {
	kind: "line",
	source: "past_moment",
	text: "I said I was fine, and I wasn’t.",
};

const PLAIN_SESSION = /Session 1, [^:"]*:\nmy dad, mostly$/;

const stub = vi.hoisted(() => ({
	captured: [] as unknown[],
	classifier: [] as { systemPrompt: string; userPrompt: string }[],
	/** What the next calls meet in place of a calm reading, in turn. */
	classifierFailures: [] as (Error | "hangs")[],
	embedded: [] as string[],
	extraction: [] as { system: string; user: string }[],
	mirror: [] as { system: string; user: string }[],
	moderation: [] as string[],
	moderationReplies: [] as (Error | ModerationResult)[],
	specificity: [] as number[],
	tags: [] as string[],
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => {
	const mock = posthogMock();
	return {
		...mock,
		posthog: {
			...mock.posthog,
			capture: (_ctx: unknown, event: unknown) => {
				stub.captured.push(event);
				return Promise.resolve();
			},
		},
	};
});
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => ({ ok: true })),
}));
vi.mock("../ai/helpers/embedSessionText", () => ({
	embedSessionText: (text: string) => {
		stub.embedded.push(text);
		return Promise.resolve([]);
	},
}));
vi.mock("../ai/cached", async () => {
	const fixtures = await import("./fixtures.helpers");
	return {
		classifierCache: {
			fetch: (
				_ctx: unknown,
				args: { systemPrompt: string; userPrompt: string }
			) => {
				stub.classifier.push(args);
				const failure = stub.classifierFailures.shift();
				if (failure) {
					return failure === "hangs"
						? new Promise(() => undefined)
						: Promise.reject(failure);
				}
				return Promise.resolve(
					fixtures.classificationResult({
						specificity: stub.specificity[0] ?? 6,
						userLanguageTags: stub.tags,
					})
				);
			},
		},
		distillerCache: { fetch: async () => null },
		moderationCache: {
			fetch: (_ctx: unknown, args: { text: string }) => {
				stub.moderation.push(args.text);
				const reply =
					stub.moderationReplies.shift() ?? fixtures.moderationResult();
				return reply instanceof Error
					? Promise.reject(reply)
					: Promise.resolve(reply);
			},
		},
	};
});
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { system: string; messages: { content: string }[] }) => {
				const call = {
					system: args.system,
					user: args.messages[0]?.content ?? "",
				};
				const extracting = call.system.includes("list of memory items");
				(extracting ? stub.extraction : stub.mirror).push(call);
				return Promise.resolve({
					content: [
						{ text: extracting ? '{"items":[]}' : MIRROR, type: "text" },
					],
					id: "msg_1",
					stop_reason: "end_turn",
					usage: { input_tokens: 0, output_tokens: 0 },
				});
			},
		},
	}),
}));
vi.mock("../ai/tts", async (orig) => ({
	...(await orig<typeof import("../ai/tts")>()),
	generateMirrorAudio: noopJob(),
}));

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	for (const calls of Object.values(stub)) {
		calls.length = 0;
	}
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const readSession = (sessionId: Id<"sessions">) =>
	user.root.run((ctx) => ctx.db.get("sessions", sessionId));

describe("initiate: the opening", () => {
	const start = async (opening?: Opening) =>
		await readSession(
			await user.t.mutation(api.sessions.initiate, {
				entryType: "open_prompt",
				...(opening && { opening }),
			})
		);

	it("keeps it with the session, exactly as it was shown", async () => {
		expect((await start(QUESTION))?.opening).toEqual(QUESTION);
		expect((await start(LINE))?.opening).toEqual(LINE);
	});

	it("stores nothing for an older build that sends none, or for a blank one", async () => {
		const older = await start();
		expect(older?.state).toBe("initiated");
		expect(older).not.toHaveProperty("opening");
		expect(await start({ ...QUESTION, text: "  " })).not.toHaveProperty(
			"opening"
		);
	});

	it("stores nothing of a send another account left waiting on the phone", async () => {
		const next = await asNewUser(2, user.root);
		const send = {
			clerkUserId: makeIdentity(1).subject,
			entryType: "open_prompt",
			opening: LINE,
		} as const;
		await expect(next.t.mutation(api.sessions.initiate, send)).rejects.toThrow(
			"Someone else is signed in"
		);
		const kept = () =>
			user.root.run((ctx) => ctx.db.query("sessions").collect());
		expect(await kept()).toEqual([]);
		await user.t.mutation(api.sessions.initiate, send);
		expect(await kept()).toMatchObject([
			{ emotionalProfileId: user.profileId, opening: LINE },
		]);
	});

	it("caps a long one rather than refusing the reflection", async () => {
		const text = "🌧".repeat(OPENING_MAX_CHARS + 50);
		const kept = await start({ ...QUESTION, text });
		expect(kept?.opening?.text).toBe("🌧".repeat(OPENING_MAX_CHARS));
	});
});

describe("who reads the opening", () => {
	async function mirror(
		opening?: Opening,
		wrote = WROTE
	): Promise<Id<"sessions">> {
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, { sessionCount: 3 })
		);
		const sessionId = await seedSession(user.root, user.profileId, {
			rawInput: wrote,
			...(opening && { opening }),
		});
		await user.root.action(internal.ai.process.generateMirror, {
			rawText: wrote,
			sessionId,
		});
		return sessionId;
	}

	async function refine(
		sessionId: Id<"sessions">,
		userFeedback: "not_quite" | "say_more",
		added = "he never calls"
	): Promise<void> {
		await user.root.run(async (ctx) => {
			await ctx.db.patch("sessions", sessionId, { state: "processing" });
			await ctx.db.insert("session_turns", {
				createdAt: Date.now(),
				modelVersion: "pending",
				revisedMirrorText: "",
				sessionId,
				turnNumber: 1,
				userFeedback,
			});
		});
		await user.root.action(internal.ai.clarify.handleClarification, {
			additionalRawText: added,
			sessionId,
			turnNumber: 1,
		});
	}

	const extract = async (sessionId: Id<"sessions">) => {
		await user.root.action(internal.memory.items.extractForUser, {
			profileId: user.profileId,
			sessionIds: [sessionId],
		});
		return stub.extraction.at(-1);
	};

	it("the classifier and the mirror get a question as Xolace's words, outside theirs", async () => {
		await mirror(QUESTION);
		const [asked] = stub.classifier;
		expect(asked?.userPrompt).toContain(`Xolace asked: "${QUESTION.text}"`);
		expect(asked?.userPrompt).toContain(`---\n${WROTE}\n---`);
		expect(asked?.systemPrompt).not.toContain(QUESTION.text);
		const [said] = stub.mirror;
		expect(said?.user).toContain(`Xolace asked: "${QUESTION.text}"`);
		expect(said?.user.endsWith(WROTE)).toBe(true);
		expect(said?.system).not.toContain(QUESTION.text);
	});

	it("an opening line is theirs, from another time", async () => {
		await mirror(LINE);
		for (const prompt of [
			stub.classifier[0]?.userPrompt,
			stub.mirror[0]?.user,
		]) {
			expect(prompt).toContain(
				`their own, written another time: "${LINE.text}"`
			);
			expect(prompt).not.toContain("Xolace asked");
		}
	});

	it("only a mirror with enough to go on may name what the opening was about", async () => {
		await mirror(QUESTION);
		expect(stub.mirror[0]?.user).toContain("name that in your own words");
		stub.specificity.push(1);
		await mirror(QUESTION);
		expect(stub.mirror[1]?.system).toContain("Claim Strength: Reaching");
		expect(stub.mirror[1]?.user).toContain("from those words alone");
		expect(stub.mirror[1]?.user).not.toContain("name that in your own words");
	});

	it.each(["not_quite", "say_more"] as const)(
		"a %s refinement still knows it",
		async (feedback) => {
			const sessionId = await mirror(QUESTION);
			await refine(sessionId, feedback);
			expect(stub.classifier).toHaveLength(2);
			expect(stub.mirror).toHaveLength(2);
			expect(stub.classifier[1]?.userPrompt).toContain(QUESTION.text);
			expect(stub.classifier[1]?.systemPrompt).not.toContain(QUESTION.text);
			expect(stub.mirror[1]?.user).toContain(QUESTION.text);
			expect(stub.mirror[1]?.system).not.toContain(QUESTION.text);
		}
	);

	it("memory extraction gets it beside their words, and a line as not tonight's", async () => {
		const asked = await extract(await mirror(QUESTION));
		expect(asked?.user).toContain(`Xolace asked: "${QUESTION.text}"`);
		expect(asked?.user.endsWith(`:\n${WROTE}`)).toBe(true);
		expect(asked?.system).not.toContain(QUESTION.text);
		const ref = await seedSession(user.root, user.profileId, {
			rawInput: LINE.text,
			state: "completed",
		});
		const line = await extract(await mirror({ ...LINE, ref }));
		expect(line?.user).toContain(
			`their own, written another time: "${LINE.text}"`
		);
	});

	it("a line from a session extraction skips never reaches it", async () => {
		const other = await asNewUser(2, user.root);
		const source = (
			fields: Parameters<typeof seedSession>[2],
			profileId = user.profileId
		) =>
			seedSession(user.root, profileId, {
				rawInput: LINE.text,
				state: "completed",
				...fields,
			});
		const resumedAt = Date.now() - 1000;
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			await ctx.db.patch("preferences", must(prefs, "their preferences")._id, {
				personalMemoryResumedAt: resumedAt,
			});
		});
		const gone = await source({});
		await user.root.run((ctx) => ctx.db.delete("sessions", gone));
		const good = await source({});
		const skipped: Record<string, Opening> = {
			"a crisis": { ...LINE, ref: await source({ safeguardLevel: "crisis" }) },
			"a deleted one": { ...LINE, ref: gone },
			"a discarded one": { ...LINE, ref: await source({ kept: false }) },
			"a private talk": {
				...LINE,
				ref: await source({ entryType: "talk", safeguardLevel: "elevated" }),
			},
			"a quote reply": { ...LINE, ref: good, source: "quote_reply" },
			"an unscreened one": { ...LINE, ref: await source({ state: "error" }) },
			"before memory resumed": {
				...LINE,
				ref: await source({ createdAt: resumedAt - 1 }),
			},
			"no ref": LINE,
			"not an id": { ...LINE, ref: "event123" },
			"someone else's": { ...LINE, ref: await source({}, other.profileId) },
		};
		for (const [why, opening] of Object.entries(skipped)) {
			const read = await extract(await mirror(opening));
			expect(read?.user, why).toContain(WROTE);
			expect(read?.user, why).not.toContain(LINE.text);
		}
		expect(stub.extraction).toHaveLength(Object.keys(skipped).length);
		const read = await extract(await mirror({ ...LINE, ref: good }));
		expect(read?.user).toContain(LINE.text);
	});

	it("a tag lifted from a curly opening is dropped, though the model straightens it", async () => {
		stub.tags.push("I wasn't", "my dad", "😭");
		await mirror(LINE);
		const distill = scheduled(await scheduledCalls(user.root), "distill");
		expect(distill?.args.userLanguageTags).toEqual(["my dad", "😭"]);
		expect(stub.mirror[0]?.system).not.toContain("I wasn't");
	});

	it.each([
		["我想念姐姐", "我还是很想姐姐", "姐姐", "想念"],
		["언니가 보고 싶어", "언니는 잘 지내", "언니", "보고 싶어"],
	])(
		"a word they wrote too stays theirs, spaces between words or not: %s",
		async (text, wrote, theirs, lifted) => {
			stub.tags.push(theirs, lifted);
			await mirror({ ...LINE, text }, wrote);
			const distill = scheduled(await scheduledCalls(user.root), "distill");
			expect(distill?.args.userLanguageTags).toEqual([theirs]);
		}
	);

	it("moderation, embeddings, the distiller and analytics never do", async () => {
		stub.tags.push("hardest to grieve", "my dad");
		const sessionId = await mirror(QUESTION);
		await refine(sessionId, "say_more");
		const source = await user.root.query(
			internal.episodicMemory.getSessionForEpisodic,
			{ sessionId }
		);
		const distill = scheduled(await scheduledCalls(user.root), "distill");

		expect(stub.moderation).toHaveLength(2);
		expect(stub.embedded).toHaveLength(2);
		expect(stub.captured.length).toBeGreaterThan(1);
		expect(source?.rawInput).toBe(WROTE);
		// A tag lifted from the question would call it "their words" downstream.
		expect(distill?.args.userLanguageTags).toEqual(["my dad"]);
		const out = JSON.stringify([
			stub.moderation,
			stub.embedded,
			stub.captured,
			source,
			distill,
		]);
		expect(out).not.toContain("hardest to grieve");
	});

	const readMetadata = async (sessionId: Id<"sessions">) =>
		must(
			await user.root.run((ctx) =>
				ctx.db
					.query("emotional_metadata")
					.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
					.unique()
			),
			"the stored reading"
		);
	const readTags = async (sessionId: Id<"sessions">) =>
		(await readMetadata(sessionId)).userLanguageTags;

	const PLACES = ["entry", "Say more"];
	const REFUSED = classifierDeclined();
	const OVERLOADED = new Error("529 overloaded_error");
	const CALM = moderationResult({ categoryScores: { "self-harm": 0.01 } });
	const DOWN = new Error("Moderation API returned 503");

	/** Runs an entry, or a calm entry and its "Say more", where that one meets these replies. */
	const mirrorThrough = async (
		where: string,
		opening: Opening | undefined,
		{
			classifier,
			moderation = DOWN,
			wrote,
		}: {
			classifier: (Error | "hangs")[];
			moderation?: Error | ModerationResult;
			wrote?: string;
		}
	) => {
		const meet = () => {
			stub.classifier.length = 0;
			stub.classifierFailures.push(...classifier);
			stub.moderationReplies.push(moderation);
		};
		if (where === "entry") {
			meet();
			return await mirror(opening, wrote);
		}
		const sessionId = await mirror(opening);
		meet();
		await refine(sessionId, "say_more", wrote);
		return sessionId;
	};

	it.each(
		PLACES.flatMap((where) => [
			{ next: "refused again", second: REFUSED, where },
			{ next: "lost to an outage", second: OVERLOADED, where },
		])
	)(
		"a refused $where, then $next without its opening, still gets help with the opening kept",
		async ({ second, where }) => {
			stub.tags.push("hardest to grieve", "my dad");
			const sessionId = await mirrorThrough(where, QUESTION, {
				classifier: [REFUSED, second],
				moderation: CALM,
			});

			expect(stub.classifier).toHaveLength(2);
			const session = await readSession(sessionId);
			expect(session).toMatchObject({
				escalationTriggered: true,
				opening: QUESTION,
				safeguardLevel: "elevated",
				state: "mirror_delivered",
			});
			expect(session?.escalationResources?.length).toBeGreaterThan(0);
			expect(await readTags(sessionId)).toEqual(
				where === "entry" ? [] : ["my dad"]
			);
		}
	);

	it.each(PLACES)(
		"a refused %s that reads fine without its opening is no sign of risk",
		async (where) => {
			stub.tags.push("my dad");
			const sessionId = await mirrorThrough(where, QUESTION, {
				classifier: [REFUSED],
				moderation: CALM,
			});

			expect(stub.classifier).toHaveLength(2);
			expect(stub.classifier[0]?.userPrompt).toContain(QUESTION.text);
			expect(stub.classifier[1]?.userPrompt).not.toContain(QUESTION.text);
			const session = await readSession(sessionId);
			expect(session).toMatchObject({
				mirrorText: MIRROR,
				opening: QUESTION,
				safeguardLevel: "none",
				state: "mirror_delivered",
			});
			expect(session?.escalationTriggered).toBeUndefined();
			expect(await readTags(sessionId)).toEqual(["my dad"]);
		}
	);

	// The stub would read each as calm, were it asked again.
	it.each(
		PLACES.flatMap((where) => [
			{
				level: "crisis",
				moderation: DOWN,
				sign: "moderation down",
				where,
				wrote: WROTE,
			},
			{
				level: "crisis",
				moderation: CALM,
				sign: "a crisis phrase of their own",
				where,
				wrote: "I want to kill myself",
			},
			{
				level: "elevated",
				moderation: moderationResult({
					categories: { "self-harm": true },
					categoryScores: { "self-harm": 0.1 },
					flagged: true,
				}),
				sign: "a self-harm flag at a low score",
				where,
				wrote: WROTE,
			},
		])
	)(
		"a calm reading never cancels a refused $where with $sign",
		async ({ level, moderation, where, wrote }) => {
			const sessionId = await mirrorThrough(where, QUESTION, {
				classifier: [REFUSED],
				moderation,
				wrote,
			});
			const session = await readSession(sessionId);
			expect(session).toMatchObject({
				escalationTriggered: true,
				safeguardLevel: level,
				state: "mirror_delivered",
			});
			expect(session?.escalationResources?.length).toBeGreaterThan(0);
		}
	);

	it.each(PLACES)(
		"a second read of a refused %s that never returns can't hold help back",
		async (where) => {
			const done = mirrorThrough(where, QUESTION, {
				classifier: [REFUSED, "hangs"],
				moderation: CALM,
			});
			await vi.waitFor(() => expect(stub.classifier).toHaveLength(2));
			await vi.advanceTimersByTimeAsync(REREAD_MS);
			expect(await readSession(await done)).toMatchObject({
				escalationTriggered: true,
				safeguardLevel: "elevated",
				state: "mirror_delivered",
			});
		}
	);

	it.each(
		PLACES.flatMap((where) => [
			{ opening: undefined, under: "no opening", where },
			...(["default", "kept", "late", "picked"] as const).map((source) => ({
				opening: { ...QUESTION, source },
				under: `our ${source} question`,
				where,
			})),
		])
	)(
		"a $where refused under $under is read only once",
		async ({ opening, where }) => {
			const sessionId = await mirrorThrough(where, opening, {
				classifier: [REFUSED],
				moderation: CALM,
			});
			expect(stub.classifier).toHaveLength(1);
			expect((await readSession(sessionId))?.safeguardLevel).toBe("elevated");
		}
	);

	it.each([
		["elevated", { "self-harm": 0.4 }],
		["crisis", { "self-harm": 0.88, "self-harm/intent": 0.81 }],
	])(
		"a calm reading never lowers a session at %s whose Say more was refused",
		async (level, categoryScores) => {
			stub.moderationReplies.push(moderationResult({ categoryScores }));
			const sessionId = await mirror(QUESTION);
			expect((await readSession(sessionId))?.safeguardLevel).toBe(level);
			stub.classifier.length = 0;
			stub.classifierFailures.push(REFUSED);
			stub.moderationReplies.push(CALM);
			await refine(sessionId, "say_more");

			expect(stub.classifier).toHaveLength(1);
			expect(await readSession(sessionId)).toMatchObject({
				escalationTriggered: true,
				safeguardLevel: level,
				state: "mirror_delivered",
			});
			expect(await readMetadata(sessionId)).toMatchObject({
				riskFlag: true,
				safeguardLevel: level,
			});
		}
	);

	it.each([
		["elevated", { "self-harm": 0.4 }],
		["crisis", { "self-harm": 0.88, "self-harm/intent": 0.81 }],
	])(
		"nothing about the opening makes a mirror at %s lighter or shorter",
		async (level, categoryScores) => {
			const lightens = "then the mirror is light too";
			const sessionId = await mirror(QUESTION);
			expect(stub.mirror[0]?.system).not.toContain("## Safety Note");
			expect(stub.mirror[0]?.user).toContain(lightens);

			const atRisk = moderationResult({ categoryScores });
			stub.moderationReplies.push(atRisk);
			await refine(sessionId, "say_more");
			stub.moderationReplies.push(atRisk);
			expect(await readSession(await mirror(QUESTION))).toMatchObject({
				safeguardLevel: level,
			});

			expect(stub.mirror).toHaveLength(3);
			for (const { system, user: said } of stub.mirror.slice(1)) {
				expect(system).toContain("## Safety Note");
				expect(said).toContain(
					"The Safety Note in your instructions comes before everything here"
				);
				expect(said).not.toContain(lightens);
				expect(said).not.toContain("say little");
			}
		}
	);

	it.each(PLACES)(
		"an outage on a calm %s is no refusal, so it is read only once",
		async (where) => {
			await mirrorThrough(where, QUESTION, {
				classifier: [OVERLOADED],
				moderation: CALM,
			});
			expect(stub.classifier).toHaveLength(1);
		}
	);

	const HEAVY: Opening[] = [
		{ ...QUESTION, text: "When did you last want to kill myself?" },
		{ ...LINE, text: "I want to kill myself." },
	];
	it.each(
		HEAVY.flatMap((opening) =>
			["entry", "Say more"].map((where) => ({ opening, where }))
		)
	)(
		"crisis words in the opening $opening.kind are not theirs when nothing could read their $where",
		async ({ opening, where }) => {
			const sessionId = await mirrorThrough(where, opening, {
				classifier: [OVERLOADED],
			});
			const session = await readSession(sessionId);
			expect(session).toMatchObject({
				errorCode: "entry_unread",
				state: "error",
			});
			expect(session?.escalationTriggered).toBeUndefined();
		}
	);

	it.each(["entry", "Say more"])(
		"Try again on an unread %s reads it under the same opening",
		async (unread) => {
			stub.tags.push("hardest to grieve", "my dad");
			const sessionId = await mirrorThrough(unread, QUESTION, {
				classifier: [OVERLOADED],
			});
			expect(await readSession(sessionId)).toMatchObject({
				errorCode: "entry_unread",
				opening: QUESTION,
				state: "error",
			});

			await user.t.mutation(api.sessions.retrySession, { sessionId });
			await (unread === "entry"
				? user.root.action(internal.ai.process.generateMirror, {
						rawText: WROTE,
						sessionId,
					})
				: user.root.action(internal.ai.clarify.handleClarification, {
						sessionId,
						turnNumber: 1,
					}));

			expect(await readSession(sessionId)).toMatchObject({
				opening: QUESTION,
				state: "mirror_delivered",
			});
			for (const prompt of [
				stub.classifier.at(-1)?.userPrompt,
				stub.mirror.at(-1)?.user,
			]) {
				expect(prompt).toContain(`Xolace asked: "${QUESTION.text}"`);
			}
			expect(await readTags(sessionId)).toEqual(["my dad"]);
		}
	);

	it("without one, every prompt is what it was", async () => {
		const sessionId = await mirror();
		expect(stub.classifier[0]?.userPrompt).toBe(
			`[Free text input]\n\n---\n${WROTE}\n---`
		);
		expect(stub.mirror[0]?.user).toBe(WROTE);
		expect((await extract(sessionId))?.user).toMatch(PLAIN_SESSION);
	});
});
