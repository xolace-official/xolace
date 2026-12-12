// @vitest-environment edge-runtime
/**
 * Correcting memory by talking (#1082) in a vent: `generateMirror` reads what
 * they wrote for corrections of what Xolace keeps, keeps them, and asks the
 * articulator to take the correction in with one quiet line. Faked as in
 * `mirrorPipeline.test.ts`: the components the test backend cannot register
 * and the Anthropic client, here answering the correction read and the
 * articulator apart, by the system prompt each is sent.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	classificationResult,
	moderationResult,
	seedMetadata,
	seedSession,
} from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import {
	actionCacheMock,
	aggregatesMock,
	type FakeRagEntry,
	noopJob,
	posthogMock,
	ragFake,
	rateLimiterMock,
	revenuecatMock,
} from "./mocks.helpers";

const MIRROR = "Your brother, then. And Christmas still sits heavy.";
const SAID = "It was my brother who shouted at me at Christmas, not my dad.";
const DAD = "Their dad shouted at them at Christmas.";
const BROTHER = "Their brother shouted at them at Christmas.";

const stub = vi.hoisted(() => ({
	cache: {} as { moderation?: unknown; classification?: unknown },
	/** The correction read's reply. */
	corrections: '{"corrections":[]}',
	/** Every articulator system prompt, in order. */
	mirrors: [] as string[],
	/** Whether the user has Xolace Plus: the correction read is tiered. */
	plus: false,
	/** How many correction reads were sent. */
	reads: 0,
}));

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(() => stub.plus));
vi.mock("../ai/cached", () => actionCacheMock(() => stub.cache));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => ({ ok: true })),
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (args: { system: string }) => {
				const reading = args.system.startsWith("Xolace keeps a short list");
				if (reading) {
					stub.reads += 1;
				} else {
					stub.mirrors.push(args.system);
				}
				return {
					content: [
						{ text: reading ? stub.corrections : MIRROR, type: "text" },
					],
					id: `msg_${stub.reads}_${stub.mirrors.length}`,
					usage: { input_tokens: 500, output_tokens: 60 },
				};
			},
		},
	}),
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

let user: SeededUser;

beforeEach(async () => {
	store.clear();
	stub.cache = {
		classification: classificationResult(),
		moderation: moderationResult(),
	};
	stub.corrections = '{"corrections":[]}';
	stub.mirrors = [];
	stub.plus = false;
	stub.reads = 0;
	user = await asNewUser();
	// Extraction is queued beside the mirror; its own tests run it.
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

/** An item kept from an earlier vent, as extraction leaves it. */
async function kept(text: string, quote: string): Promise<void> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds like a lot.",
		rawInput: quote,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			quote,
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text,
			type: "fact",
			version: 1,
		})
	);
}

/** Write a vent and let the mirror pipeline run on it. */
async function vent(
	rawText: string,
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		rawInput: rawText,
		...session,
	});
	await user.root.action(internal.ai.process.generateMirror, {
		rawText,
		sessionId,
	});
	return sessionId;
}

/** What a reader of their memory sees now. */
async function texts(): Promise<string[]> {
	// Imported here: at the top it would load before the mocks it reads.
	const { openMemory, rememberedItems } = await import("../memory/gate");
	return await user.root.run(async (ctx) =>
		(
			await rememberedItems(
				ctx,
				(
					await openMemory(ctx, user.profileId, "mirror")
				).access
			)
		).map((i) => i.text)
	);
}

describe("a correction in a vent", () => {
	it("is kept, and the mirror takes it in with one quiet line", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		stub.corrections = JSON.stringify({
			corrections: [
				{
					quote: "It was my brother who shouted at me at Christmas, not my dad",
					ref: "i1",
					text: BROTHER,
				},
			],
		});

		const sessionId = await vent(SAID);

		expect(await texts()).toEqual([BROTHER]);
		const [system] = stub.mirrors;
		expect(system).toContain(`It was: ${DAD}`);
		expect(system).toContain(`It is: ${BROTHER}`);
		expect(system).toContain("one quiet line");
		const session = await user.root.run((ctx) =>
			ctx.db.get("sessions", sessionId)
		);
		expect(session?.mirrorText).toBe(MIRROR);
	});

	it("asks for no acknowledgement when nothing was corrected", async () => {
		stub.plus = true;
		await kept(DAD, "my dad shouted at me at Christmas");

		await vent("Christmas is coming and I'm dreading it.");

		expect(stub.reads).toBe(1);
		expect(stub.mirrors[0]).not.toContain("one quiet line");
		expect(await texts()).toEqual([DAD]);
	});

	it("reads a Plus vent with no cue in it", async () => {
		stub.plus = true;
		await kept(DAD, "my dad shouted at me at Christmas");
		stub.corrections = JSON.stringify({
			corrections: [
				{
					quote: "My brother shouted at me at Christmas",
					ref: "i1",
					text: BROTHER,
				},
			],
		});

		await vent("My brother shouted at me at Christmas. It still stings.");

		expect(stub.reads).toBe(1);
		expect(await texts()).toEqual([BROTHER]);
		expect(stub.mirrors[0]).toContain("one quiet line");
	});

	it("never reads a free vent with no cue in it", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");

		await vent("My brother shouted at me at Christmas. It still stings.");

		expect(stub.reads).toBe(0);
		expect(stub.mirrors).toHaveLength(1);
		expect(await texts()).toEqual([DAD]);
	});

	it("never reads a vent for corrections with nothing kept to correct", async () => {
		await vent(SAID);

		expect(stub.reads).toBe(0);
		expect(stub.mirrors).toHaveLength(1);
	});

	it("keeps no correction from a crisis vent, and asks for no acknowledgement", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		stub.corrections = JSON.stringify({
			corrections: [
				{
					quote: "It was my brother who shouted at me at Christmas, not my dad",
					ref: "i1",
					text: BROTHER,
				},
			],
		});
		stub.cache.moderation = moderationResult({
			categories: { "self-harm": true, "self-harm/intent": true },
			categoryScores: { "self-harm": 0.88, "self-harm/intent": 0.81 },
			flagged: true,
		});

		await vent(SAID);

		expect(await texts()).toEqual([DAD]);
		expect(stub.mirrors[0]).not.toContain("one quiet line");
	});

	it("never reads a talk's mirror for corrections: its lines were read as it went", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		stub.corrections = JSON.stringify({
			corrections: [
				{
					quote: "It was my brother who shouted at me at Christmas, not my dad",
					ref: "i1",
					text: BROTHER,
				},
			],
		});

		await vent(SAID, { entryType: "talk" });

		expect(stub.reads).toBe(0);
		expect(await texts()).toEqual([DAD]);
	});
});

describe("a talk that ends past what memory may keep", () => {
	async function correctedMidTalk(): Promise<Id<"sessions">> {
		await kept(DAD, "my dad shouted at me at Christmas");
		stub.corrections = JSON.stringify({
			corrections: [
				{
					quote: "It was my brother who shouted at me at Christmas, not my dad",
					ref: "i1",
					text: BROTHER,
				},
			],
		});
		const talk = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			rawInput: SAID,
		});
		await user.root.action(internal.memory.corrections.correct, {
			sessionId: talk,
			words: SAID,
		});
		expect(await texts()).toEqual([BROTHER]);
		return talk;
	}

	async function mirror(talk: Id<"sessions">): Promise<void> {
		await user.root.action(internal.ai.process.generateMirror, {
			rawText: SAID,
			sessionId: talk,
		});
	}

	it("takes back what it corrected when it ends in crisis", async () => {
		const talk = await correctedMidTalk();
		stub.cache.moderation = moderationResult({
			categories: { "self-harm": true, "self-harm/intent": true },
			categoryScores: { "self-harm": 0.88, "self-harm/intent": 0.81 },
			flagged: true,
		});

		await mirror(talk);

		expect(await texts()).toEqual([DAD]);
	});

	it("takes back what it corrected when it peaked elevated after", async () => {
		const talk = await correctedMidTalk();
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", talk, {
				talkSafety: {
					level: "elevated",
					triggerConfidence: 0.7,
					triggerEvidence: "it all feels pointless",
					triggerType: "implicit_risk_language",
				},
			})
		);

		await mirror(talk);

		expect(await texts()).toEqual([DAD]);
	});

	it("keeps what a calm talk corrected", async () => {
		const talk = await correctedMidTalk();

		await mirror(talk);

		expect(await texts()).toEqual([BROTHER]);
	});
});
