// @vitest-environment edge-runtime
/**
 * Tools and outcomes (#1079, the support kit hooks): Xolace notices what
 * helps a user and keeps it as a suggested tool item; a follow-up answer
 * credits the tool used before it, and recall returns tool items beside
 * episodes. Driven through the memory module: extraction with a model whose
 * reply each test sets, a real follow-up answer, recall through the gate.
 * The model is the only stand-in; RAG is the in-memory fake.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { openMemory, rememberedItems } from "./gate";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/** What the model "returns". */
const model = vi.hoisted(() => ({ reply: '{"items":[]}' }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async () => ({
				content: [{ text: model.reply, type: "text" }],
				id: "msg_1",
				usage: { input_tokens: 1200, output_tokens: 300 },
			}),
		},
	}),
}));

const replyWith = (items: Record<string, unknown>[]) => {
	model.reply = JSON.stringify({ items });
};

const VENT =
	"Work was loud again. I went for a walk round the block and it really helped, I came back calmer.";

/** A tool as the model proposes it: they said the walk helped. */
const WALK_TOOL = {
	importance: "medium",
	origin: "stated",
	quote: "I went for a walk round the block and it really helped",
	session: 1,
	text: "A walk round the block helps them.",
	tool: {
		how_to_tell: "They come back calmer.",
		steps: ["Step outside", "Walk once round the block"],
		when_to_use: "When work gets loud and they feel wound up.",
	},
	type: "tool",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.reply = '{"items":[]}';
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

/** A finished session, as the mirror pipeline leaves it. */
async function finished(
	rawInput: string,
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds like a lot.",
		rawInput,
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {});
	return sessionId;
}

/** Queue sessions for extraction, as ingesting them does, and let it all run. */
async function extract(...sessionIds: Id<"sessions">[]) {
	for (const sessionId of sessionIds) {
		await user.root.mutation(internal.memory.items.enqueueExtraction, {
			sessionId,
		});
	}
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

const remembered = () =>
	user.root.run(async (ctx) =>
		rememberedItems(
			ctx,
			(await openMemory(ctx, user.profileId, "memoryProfileWriter")).access
		)
	);

describe("tools from what helped", () => {
	it("keeps what they said helped as a suggested tool: when, steps and how to tell", async () => {
		replyWith([WALK_TOOL]);
		await extract(await finished(VENT));

		const [tool] = await remembered();
		expect(tool).toMatchObject({
			origin: "stated",
			status: "suggested",
			text: "A walk round the block helps them.",
			told: true,
			tool: {
				howToTell: "They come back calmer.",
				steps: ["Step outside", "Walk once round the block"],
				whenToUse: "When work gets loud and they feel wound up.",
			},
			type: "tool",
		});
	});
});

// ---------------------------------------------------------------
// Outcomes: a follow-up answer credits the tool used before it
// ---------------------------------------------------------------

const MINUTE = 60_000;

/** A tool they said helped in a new session, extracted and kept. */
async function toolFrom(
	rawInput: string,
	proposed: Record<string, unknown> = WALK_TOOL
): Promise<{ sessionId: Id<"sessions">; toolId: Id<"memory_items"> }> {
	replyWith([proposed]);
	const sessionId = await finished(rawInput);
	await extract(sessionId);
	const tool = (await remembered()).find((i) => i.text === proposed.text);
	if (!tool) {
		throw new Error("the tool was not kept");
	}
	return { sessionId, toolId: tool.id };
}

/** A follow-up card waiting on a session, as its workflow leaves it. */
const cardFor = (
	sessionId: Id<"sessions">,
	fields: Partial<Doc<"follow_up_cards">> = {}
) =>
	user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "shown",
			tier: "standard",
			workflowId: "wf1" as WorkflowId,
			...fields,
		})
	);

/** Answer a card in the app, then let what it scheduled run. */
async function answer(
	cardId: Id<"follow_up_cards">,
	response: Doc<"follow_up_cards">["userResponse"] & string
) {
	vi.advanceTimersByTime(MINUTE);
	await user.t.mutation(api.followUps.resolveCard, { cardId, response });
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

const outcomes = () =>
	user.root.run((ctx) => ctx.db.query("memory_outcome_events").collect());

const weightOf = async (id: Id<"memory_items">) =>
	(await remembered()).find((i) => i.id === id)?.importance;

describe("outcomes", () => {
	it("a lighter answer records an outcome linked to the tool used before it, and raises its weight", async () => {
		const { sessionId, toolId } = await toolFrom(VENT);
		const before = await weightOf(toolId);
		const cardId = await cardFor(sessionId);

		await answer(cardId, "lighter");

		expect(await outcomes()).toMatchObject([
			{ answer: "lighter", cardId, itemId: toolId, sessionId },
		]);
		expect(await weightOf(toolId)).toBeGreaterThan(before ?? 1);
	});

	it("fades a tool that leaves them heavier or still with it, but never drops it", async () => {
		const { sessionId, toolId } = await toolFrom(VENT);
		const weights = [await weightOf(toolId)];
		for (const response of ["still_here", "heavier", "heavier"] as const) {
			await answer(await cardFor(sessionId), response);
			weights.push(await weightOf(toolId));
		}
		for (let i = 1; i < weights.length; i++) {
			expect(weights[i]).toBeLessThan(weights[i - 1] ?? 0);
		}
		for (let i = 0; i < 10; i++) {
			await answer(await cardFor(sessionId), "heavier");
		}
		expect(await weightOf(toolId)).toBeGreaterThan(0);
		expect(await outcomes()).toHaveLength(13);
	});

	it("credits the tool used most recently before the answer", async () => {
		const { sessionId } = await toolFrom(VENT);
		vi.advanceTimersByTime(MINUTE);
		const later = await toolFrom(
			"Rough night. Calling my friend Kofi helped a lot.",
			{
				...WALK_TOOL,
				quote: "Calling my friend Kofi helped a lot",
				text: "Calling their friend Kofi helps them.",
				tool: { steps: ["Call Kofi"], when_to_use: "On a rough night." },
			}
		);

		await answer(await cardFor(sessionId), "lighter");

		expect((await outcomes()).map((o) => o.itemId)).toEqual([later.toolId]);
	});

	it("credits nothing used before the session the follow-up asks about", async () => {
		await toolFrom(VENT);
		vi.advanceTimersByTime(MINUTE);
		const quiet = await finished("Work was fine today.");

		await answer(await cardFor(quiet), "lighter");

		expect(await outcomes()).toEqual([]);
	});

	it("credits nothing for a dismiss, a crisis follow-up or with memory off", async () => {
		const { sessionId, toolId } = await toolFrom(VENT);
		const before = await weightOf(toolId);

		await answer(await cardFor(sessionId), "dismissed");
		await answer(await cardFor(sessionId, { tier: "acute" }), "lighter");
		expect(await outcomes()).toEqual([]);
		expect(await weightOf(toolId)).toBe(before);

		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		await answer(await cardFor(sessionId), "lighter");
		expect(await outcomes()).toEqual([]);
	});

	it("credits nothing to a tool they declined", async () => {
		const { sessionId, toolId } = await toolFrom(VENT);
		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", toolId, { status: "declined" })
		);

		await answer(await cardFor(sessionId), "lighter");

		expect(await outcomes()).toEqual([]);
	});
});
