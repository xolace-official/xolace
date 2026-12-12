// @vitest-environment edge-runtime
/**
 * Correcting memory by talking (#1082) in a Talk: the person's new line is
 * read for corrections beside the turn's recall, a correction is kept, and
 * the next turn hears it, to take in with one quiet line. The Anthropic
 * client answers the correction read only; the RAG fake stands in for recall.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";

const SAID = "It was my brother who shouted at me at Christmas, not my dad.";
const DAD = "Their dad shouted at them at Christmas.";
const BROTHER = "Their brother shouted at them at Christmas.";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const model = vi.hoisted(() => ({
	/** Whether the user has Xolace Plus: the correction read is tiered. */
	plus: false,
	reads: 0,
	reply: '{"corrections":[]}',
}));

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../revenuecat", async () =>
	(await mocks()).revenuecatMock(() => model.plus)
);
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async () => {
				model.reads += 1;
				return {
					content: [{ text: model.reply, type: "text" }],
					id: `msg_${model.reads}`,
					usage: { input_tokens: 400, output_tokens: 40 },
				};
			},
		},
	}),
}));

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	store.clear();
	model.plus = false;
	model.reads = 0;
	model.reply = '{"corrections":[]}';
	user = await asNewUser();
});

afterEach(() => {
	vi.useRealTimers();
});

/** An item kept from an earlier vent, as extraction leaves it. */
async function kept(): Promise<void> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds like a lot.",
		rawInput: "my dad shouted at me at Christmas",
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
			quote: "my dad shouted at me at Christmas",
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text: DAD,
			type: "fact",
			version: 1,
		})
	);
}

function correcting(): void {
	model.reply = JSON.stringify({
		corrections: [
			{
				quote: "It was my brother who shouted at me at Christmas, not my dad",
				ref: "i1",
				text: BROTHER,
			},
		],
	});
}

async function liveTalk(
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	return await seedSession(user.root, user.profileId, {
		entryType: "talk",
		state: "initiated",
		talkKey: "key",
		talkMemory: "",
		talkRecall: { lines: [], surfaced: [] },
		...session,
	});
}

/** The person says a line; the next turn reads what recall left it. */
async function nextTurnAfter(
	talk: Id<"sessions">,
	said: string | null = SAID
): Promise<string> {
	await user.root.action(internal.talk.remember.recall, {
		query: SAID,
		said: said ?? undefined,
		sessionId: talk,
	});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	const turn = await user.root.query(internal.talk.remember.forTurn, {
		sessionId: talk,
		talkKey: "key",
	});
	return turn?.recall ?? "";
}

async function texts(): Promise<string[]> {
	const { openMemory, rememberedItems } = await import("../memory/gate");
	return await user.root.run(async (ctx) =>
		(
			await rememberedItems(
				ctx,
				(
					await openMemory(ctx, user.profileId, "talk")
				).access
			)
		).map((i) => i.text)
	);
}

describe("a correction in a talk", () => {
	it("is kept, and the next turn takes it in with one quiet line", async () => {
		await kept();
		correcting();

		const recall = await nextTurnAfter(await liveTalk());

		expect(await texts()).toEqual([BROTHER]);
		expect(recall).toContain(BROTHER);
		expect(recall).toContain(DAD);
		expect(recall).toContain("one quiet line");
	});

	it("is heard by one turn only", async () => {
		await kept();
		correcting();
		const talk = await liveTalk();
		await nextTurnAfter(talk);
		model.reply = '{"corrections":[]}';

		const later = await nextTurnAfter(talk, "Anyway, work was fine.");

		expect(later).not.toContain("one quiet line");
		expect(await texts()).toEqual([BROTHER]);
	});

	it("is heard by one turn only, even when the next search fails", async () => {
		await kept();
		correcting();
		const talk = await liveTalk();
		await nextTurnAfter(talk);
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", talk, {
				talkRecall: {
					corrected: [{ now: BROTHER, was: DAD }],
					lines: ["Last week: Christmas with the family."],
					surfaced: [],
				},
			})
		);

		await user.root.mutation(internal.talk.remember.storeRecall, {
			failed: true,
			matches: [],
			sessionId: talk,
		});
		const turn = await user.root.query(internal.talk.remember.forTurn, {
			sessionId: talk,
			talkKey: "key",
		});

		expect(turn?.recall).not.toContain("one quiet line");
		expect(turn?.recall).toContain("Christmas with the family");
	});

	it("is never kept from a talk that turned elevated", async () => {
		await kept();
		correcting();
		const talk = await liveTalk({
			talkSafety: {
				level: "elevated",
				triggerConfidence: 0.7,
				triggerEvidence: "hopeless",
				triggerType: "implicit_risk_language",
			},
		});

		const recall = await nextTurnAfter(talk);

		expect(await texts()).toEqual([DAD]);
		expect(recall).not.toContain("one quiet line");
	});

	it("is never read for from a recall scheduled before corrections existed", async () => {
		await kept();
		correcting();

		await nextTurnAfter(await liveTalk(), null);

		expect(model.reads).toBe(0);
		expect(await texts()).toEqual([DAD]);
	});

	it("reads a Plus line with no cue in it", async () => {
		model.plus = true;
		await kept();
		model.reply = JSON.stringify({
			corrections: [
				{
					quote: "my brother shouted at me at Christmas",
					ref: "i1",
					text: BROTHER,
				},
			],
		});

		const recall = await nextTurnAfter(
			await liveTalk(),
			"So my brother shouted at me at Christmas."
		);

		expect(model.reads).toBe(1);
		expect(await texts()).toEqual([BROTHER]);
		expect(recall).toContain("one quiet line");
	});

	it("never reads a free line with no cue in it", async () => {
		await kept();
		correcting();

		const recall = await nextTurnAfter(
			await liveTalk(),
			"So my brother shouted at me at Christmas."
		);

		expect(model.reads).toBe(0);
		expect(await texts()).toEqual([DAD]);
		expect(recall).not.toContain("one quiet line");
	});
});
