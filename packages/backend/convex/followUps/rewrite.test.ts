// @vitest-environment edge-runtime
/**
 * A follow-up anchored on a tool (#1104): once memory has read the session,
 * its follow-up is rewritten to ask about the tool the user said helped in
 * it, and the answer credits exactly that tool. Driven through the real
 * path: the follow-up's start, extraction with a model whose replies each
 * test sets, the check-in's read and its answer. The model is the only
 * stand-in (the workflow's start and cancel are faked, as its sleeps aren't
 * under test); RAG is the in-memory fake.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	noopJob,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import type { AnchorAnswer } from "./anchors";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../jobs/profileStats", () => ({ updateAfterSession: noopJob() }));
vi.mock("../ai/reflectionAgent/trigger", () => ({
	onSessionComplete: noopJob(),
}));

const CARD_TEXT = "Work was loud on Tuesday. How is it sitting now?";
const QUESTION = "The walk round the block helped last time. Did it help now?";

/**
 * The model: extraction gets `items`, the card writer `CARD_TEXT`, the
 * anchor's writer `question` (or a failure). Every prompt is kept.
 */
const model = vi.hoisted(() => ({
	failQuestion: false,
	items: '{"items":[]}',
	prompts: [] as { system: string; user: string }[],
	question: "",
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (req: { messages: { content: string }[]; system: string }) => {
				const prompt = { system: req.system, user: req.messages[0].content };
				model.prompts.push(prompt);
				const asked = prompt.user.startsWith("Write the question");
				if (asked && model.failQuestion) {
					return Promise.reject(new Error("overloaded"));
				}
				let text = model.items;
				if (asked) {
					text = model.question;
				} else if (prompt.user.startsWith("Write the check-in")) {
					text = CARD_TEXT;
				}
				return Promise.resolve({
					content: [{ text, type: "text" }],
					id: `msg_${model.prompts.length}`,
					usage: { input_tokens: 900, output_tokens: 40 },
				});
			},
		},
	}),
}));
// The workflow's sleeps aren't under test: only its start and cancel.
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	let n = 0;
	class WorkflowManager extends real.WorkflowManager {
		start = () => {
			n += 1;
			return Promise.resolve(`wf_${n}` as never);
		};
		cancel = () => Promise.resolve();
	}
	return { ...real, WorkflowManager };
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const WALK_TEXT = "A walk round the block helps them.";
const WALK_TOOL = {
	importance: "medium",
	origin: "stated",
	quote: "I went for a walk round the block and it really helped",
	session: 1,
	text: WALK_TEXT,
	tool: {
		how_to_tell: "They come back calmer.",
		steps: ["Step outside", "Walk once round the block"],
		when_to_use: "When work gets loud and they feel wound up.",
	},
	type: "tool",
};
const VENT =
	"Work was loud again. I went for a walk round the block and it really helped, I came back calmer.";

const reply = (...items: Record<string, unknown>[]) => {
	model.items = JSON.stringify({ items });
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.failQuestion = false;
	model.items = '{"items":[]}';
	model.prompts = [];
	model.question = QUESTION;
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

/** A finished session that earned a follow-up, and the follow-up's start. */
async function sessionWithFollowUp(
	rawInput = VENT,
	safeguardLevel?: Doc<"sessions">["safeguardLevel"]
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		confirmationState: "confirmed",
		mirrorText: "That sounds like a lot to carry.",
		rawInput,
		requiresFollowUp: true,
		state: "completed",
		...(safeguardLevel ? { safeguardLevel } : {}),
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		intensity: 6,
		...(safeguardLevel ? { safeguardLevel } : {}),
	});
	await user.root.action(internal.followUps.startFollowUpWorkflow, {
		sessionId,
	});
	return sessionId;
}

/** Memory reads the session, as ingesting it queues, and all of it runs. */
async function extract(sessionId: Id<"sessions">) {
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

async function cardOf(
	sessionId: Id<"sessions">
): Promise<Doc<"follow_up_cards">> {
	const card = await user.root.run((ctx) =>
		ctx.db
			.query("follow_up_cards")
			.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
			.first()
	);
	if (!card) {
		throw new Error("no follow-up started");
	}
	return card;
}

/** The tools extraction kept from a session. */
const toolsKept = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect()).filter(
			(i) => i.type === "tool" && i.source.kind === "session"
		)
	);

const weightOf = async (id: Id<"memory_items">) =>
	(await user.root.run((ctx) => ctx.db.get("memory_items", id)))?.importance;

const outcomes = () =>
	user.root.run((ctx) => ctx.db.query("memory_outcome_events").collect());

const questionsAsked = () =>
	model.prompts.filter((p) => p.user.startsWith("Write the question"));

/** A session whose follow-up memory anchored on the walk. */
async function anchoredOnWalk() {
	reply(WALK_TOOL);
	const sessionId = await sessionWithFollowUp();
	await extract(sessionId);
	const card = await cardOf(sessionId);
	const [walk] = await toolsKept();
	if (!(walk && card.anchorKind === "tool")) {
		throw new Error("the follow-up was not anchored on the walk");
	}
	return { card, sessionId, toolId: walk._id };
}

/** Answer in the app, as a build sends it, then let what it scheduled run. */
async function answer(
	cardId: Id<"follow_up_cards">,
	response: "lighter" | "still_here" | "heavier" | "processed",
	anchorAnswer?: AnchorAnswer
) {
	vi.advanceTimersByTime(MINUTE);
	await user.t.mutation(api.followUps.resolveCard, {
		cardId,
		response,
		...(anchorAnswer ? { anchorAnswer } : {}),
	});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

describe("the rewrite after extraction", () => {
	it("anchors a follow-up on the tool they said helped in that session, and asks about it", async () => {
		const { card, toolId } = await anchoredOnWalk();

		expect(card).toMatchObject({
			anchorItemId: toolId,
			anchorKind: "tool",
			anchorQuestion: QUESTION,
			// Old builds, the nudge and the widget still read a feeling question.
			cardText: CARD_TEXT,
			status: "pending",
		});
		const anchor = await user.t.query(api.followUps.waiting.getAnchor, {
			cardId: card._id,
		});
		expect(anchor).toEqual({
			answers: [
				{ answer: "helped", label: "It helped", response: "lighter" },
				{ answer: "a_little", label: "A little", response: "lighter" },
				{
					answer: "not_this_time",
					label: "Not this time",
					response: "still_here",
				},
				{
					answer: "didnt_get_to_it",
					label: "Didn't get to it",
					response: "still_here",
				},
			],
			kind: "tool",
			question: QUESTION,
		});
		const [asked] = questionsAsked();
		expect(asked?.user).toContain(WALK_TEXT);
	});

	it("leaves the first text once a nudge has gone", async () => {
		reply(WALK_TOOL);
		const sessionId = await sessionWithFollowUp();
		await user.root.mutation(internal.followUps.sendFollowUpNudge, {
			workflowId: (await cardOf(sessionId)).workflowId,
		});
		await extract(sessionId);

		const card = await cardOf(sessionId);
		expect(card.anchorKind).toBeUndefined();
		expect(card.cardText).toBe(CARD_TEXT);
		expect(questionsAsked()).toEqual([]);
	});

	it("leaves the first text once they have come back to it", async () => {
		reply(WALK_TOOL);
		const sessionId = await sessionWithFollowUp();
		vi.advanceTimersByTime(DAY);
		await user.t.mutation(api.followUps.markReturn, {});
		const { _id } = await cardOf(sessionId);
		await user.t.mutation(api.followUps.markShown, { cardId: _id });
		await extract(sessionId);

		expect((await cardOf(sessionId)).anchorKind).toBeUndefined();
		expect(questionsAsked()).toEqual([]);
	});

	it("rewrites once: a late rewrite keeps the first anchor's text", async () => {
		const { sessionId } = await anchoredOnWalk();
		model.question = "Something else entirely?";
		await user.root.action(internal.followUps.rewrite.rewrite, { sessionId });

		expect((await cardOf(sessionId)).anchorQuestion).toBe(QUESTION);
	});

	it("keeps the mirror when the writer fails", async () => {
		model.failQuestion = true;
		reply(WALK_TOOL);
		const sessionId = await sessionWithFollowUp();
		await extract(sessionId);

		const card = await cardOf(sessionId);
		expect(card.anchorKind).toBeUndefined();
		expect(
			(
				await user.t.query(api.followUps.waiting.getAnchor, {
					cardId: card._id,
				})
			)?.kind
		).toBe("mirror");
	});

	it("anchors a follow-up that starts after memory already read its session", async () => {
		reply(WALK_TOOL);
		const sessionId = await seedSession(user.root, user.profileId, {
			confirmationState: "confirmed",
			mirrorText: "That sounds like a lot to carry.",
			rawInput: VENT,
			requiresFollowUp: true,
			state: "completed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, { intensity: 6 });
		await extract(sessionId);
		await user.root.action(internal.followUps.startFollowUpWorkflow, {
			sessionId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await cardOf(sessionId)).toMatchObject({
			anchorKind: "tool",
			anchorQuestion: QUESTION,
		});
	});
});

describe("what the writer may read", () => {
	it("never anchors on an inferred tool", async () => {
		reply({ ...WALK_TOOL, origin: "inferred", quote: undefined });
		const sessionId = await sessionWithFollowUp();
		await extract(sessionId);

		expect((await cardOf(sessionId)).anchorKind).toBeUndefined();
		expect(questionsAsked()).toEqual([]);
	});

	it("never anchors on a tool from another session", async () => {
		reply(WALK_TOOL);
		await extract(
			await seedSession(user.root, user.profileId, {
				rawInput: VENT,
				state: "completed",
			})
		);
		expect(await toolsKept()).toHaveLength(1);

		reply();
		vi.advanceTimersByTime(DAY);
		const sessionId = await sessionWithFollowUp("Work was loud again.");
		await extract(sessionId);

		expect((await cardOf(sessionId)).anchorKind).toBeUndefined();
		expect(questionsAsked()).toEqual([]);
	});

	it("never rewrites with memory off", async () => {
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		reply(WALK_TOOL);
		const sessionId = await sessionWithFollowUp();
		await extract(sessionId);

		expect((await cardOf(sessionId)).anchorKind).toBeUndefined();
		expect(questionsAsked()).toEqual([]);
	});

	it("gives an acute follow-up no memory and no anchor", async () => {
		await memoryProfile();
		reply(WALK_TOOL);
		const sessionId = await sessionWithFollowUp(VENT, "crisis");
		await extract(sessionId);

		const card = await cardOf(sessionId);
		expect(card.tier).toBe("acute");
		expect(card.anchorKind).toBeUndefined();
		expect(questionsAsked()).toEqual([]);
		const written = model.prompts.find((p) =>
			p.user.startsWith("Write the check-in")
		);
		expect(written?.user).not.toContain(TOLD_LINE);
		expect(written?.user).not.toContain(GUESS_LINE);
	});

	it("reads only what they told Xolace: never a line resting on a guess", async () => {
		await memoryProfile();
		const { card } = await anchoredOnWalk();
		expect(card.anchorKind).toBe("tool");

		const written = model.prompts.filter(
			(p) =>
				p.user.startsWith("Write the check-in") ||
				p.user.startsWith("Write the question")
		);
		expect(written).toHaveLength(2);
		for (const prompt of written) {
			expect(prompt.user).toContain(TOLD_LINE);
			for (const line of [GUESS_LINE, EARLIER_TOOL_LINE, MOMENT_LINE]) {
				expect(prompt.user).not.toContain(line);
			}
		}
	});

	it("never reads the semantic profile, which cites no item", async () => {
		await user.root.run(async (ctx) => {
			const id = await ctx.db.insert("semantic_profiles", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				recurringThemes: SEMANTIC_LINE,
				version: 1,
				writerVersion: "test",
			});
			await ctx.db.patch("emotional_profiles", user.profileId, {
				currentSemanticProfileId: id,
			});
		});
		const { card } = await anchoredOnWalk();
		expect(card.anchorKind).toBe("tool");

		const written = model.prompts.filter(
			(p) =>
				p.user.startsWith("Write the check-in") ||
				p.user.startsWith("Write the question")
		);
		expect(written).toHaveLength(2);
		for (const prompt of written) {
			expect(prompt.user).not.toContain(SEMANTIC_LINE);
		}
	});
});

const TOLD_LINE = "Their sister Jade lives in Leeds.";
const GUESS_LINE = "Sundays tend to weigh on them.";
const EARLIER_TOOL_LINE = "Breathing out slowly helped them before.";
const MOMENT_LINE = "Monday mornings tend to be hard.";
const SEMANTIC_LINE = "Keeps coming back to the deadline at work.";

/**
 * A memory profile with one told line and lines a follow-up never reads: one
 * resting on a guess, a told tool from another session and a confirmed
 * anticipated moment.
 */
async function memoryProfile() {
	const now = Date.now();
	await user.root.run(async (ctx) => {
		const item = (fields: Partial<Doc<"memory_items">>) =>
			ctx.db.insert("memory_items", {
				createdAt: now,
				emotionalProfileId: user.profileId,
				importance: 0.6,
				lastSeenAt: now,
				latest: true,
				origin: "stated",
				sightings: 2,
				source: { kind: "user" },
				status: "suggested",
				text: "",
				type: "fact",
				version: 1,
				...fields,
			});
		const told = await item({ quote: "my sister Jade", text: TOLD_LINE });
		const guess = await item({ origin: "inferred", text: GUESS_LINE });
		const earlierTool = await item({
			quote: "breathing out slowly helped",
			text: EARLIER_TOOL_LINE,
			type: "tool",
		});
		const moment = await item({
			moment: { every: "week", on: 1, part: "morning" },
			origin: "inferred",
			sightings: 3,
			status: "confirmed",
			text: MOMENT_LINE,
			type: "anticipated_moment",
		});
		await ctx.db.insert("memory_profiles", {
			emotionalProfileId: user.profileId,
			lines: [
				{ at: now, itemIds: [told], section: "people", text: TOLD_LINE },
				{ at: now, itemIds: [guess], section: "weighs", text: GUESS_LINE },
				{
					at: now,
					itemIds: [earlierTool],
					section: "helps",
					text: EARLIER_TOOL_LINE,
				},
				{ at: now, itemIds: [moment], section: "weighs", text: MOMENT_LINE },
			],
			updatedAt: now,
			version: 1,
			writerVersion: "test",
		});
	});
}

describe("the anchored tool's credit", () => {
	it.each([
		["helped", "lighter", 0.1],
		["a_little", "lighter", 0.05],
		["not_this_time", "still_here", -0.05],
	] as const)(
		"%s moves the walk's weight by %s",
		async (given, response, step) => {
			const { card, toolId } = await anchoredOnWalk();
			const before = (await weightOf(toolId)) ?? 0;

			await answer(card._id, response, given);

			expect(await weightOf(toolId)).toBeCloseTo(before + step);
			expect(await outcomes()).toEqual([
				expect.objectContaining({ cardId: card._id, itemId: toolId }),
			]);
		}
	);

	it("moves nothing when they didn't get to it", async () => {
		const { card, toolId } = await anchoredOnWalk();
		const before = await weightOf(toolId);

		await answer(card._id, "still_here", "didnt_get_to_it");

		expect(await weightOf(toolId)).toBe(before);
		expect(await outcomes()).toEqual([]);
	});

	it("credits the anchored tool, not one used after it, once", async () => {
		const { card, toolId } = await anchoredOnWalk();
		vi.advanceTimersByTime(DAY);
		reply({
			...WALK_TOOL,
			quote: "a hot shower helped",
			text: "A hot shower helps them.",
		});
		await extract(
			await seedSession(user.root, user.profileId, {
				rawInput: "A hot shower helped tonight.",
				state: "completed",
			})
		);
		const shower = (await toolsKept()).find((t) => t._id !== toolId);
		const showerBefore = shower && (await weightOf(shower._id));

		await answer(card._id, "lighter", "helped");
		await user.root.mutation(internal.memory.tools.creditAnswer, {
			cardId: card._id,
		});

		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "lighter", itemId: toolId }),
		]);
		expect(shower && (await weightOf(shower._id))).toBe(showerBefore);
	});

	it("counts an older build's I worked through it as lighter", async () => {
		const { card, toolId } = await anchoredOnWalk();
		const before = (await weightOf(toolId)) ?? 0;

		await answer(card._id, "processed");

		expect(await weightOf(toolId)).toBeCloseTo(before + 0.1);
		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "lighter", itemId: toolId }),
		]);
	});

	it("credits the anchored tool by an older build's feeling answer", async () => {
		const { card, toolId } = await anchoredOnWalk();
		const before = (await weightOf(toolId)) ?? 0;

		await answer(card._id, "heavier");

		expect(await weightOf(toolId)).toBeCloseTo(before - 0.15);
		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "heavier", itemId: toolId }),
		]);
	});

	it("credits nothing once the session turned out a crisis", async () => {
		const { card, sessionId, toolId } = await anchoredOnWalk();
		const before = await weightOf(toolId);
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, { safeguardLevel: "crisis" })
		);

		await answer(card._id, "lighter", "helped");

		expect(await weightOf(toolId)).toBe(before);
		expect(await outcomes()).toEqual([]);
	});
});

// =============================================================
// A person or other told item (#1106): the third rung, when the session
// told memory of no tool that helped.
// =============================================================

const TOLD_QUESTION = "How are things feeling with Jade since?";
const JADE_TEXT = "Their sister Jade has gone quiet on them.";
const JADE = {
	importance: "high",
	origin: "stated",
	quote: "my sister Jade hasn't called in weeks",
	session: 1,
	text: JADE_TEXT,
	type: "person",
};
const JOB = {
	importance: "medium",
	origin: "stated",
	quote: "I started a new job in September",
	session: 1,
	text: "They started a new job in September.",
	type: "fact",
};
const JADE_VENT =
	"I started a new job in September and my sister Jade hasn't called in weeks. It's eating at me.";

/** A session whose follow-up memory anchored on Jade. */
async function anchoredOnJade() {
	model.question = TOLD_QUESTION;
	reply(JOB, JADE);
	const sessionId = await sessionWithFollowUp(JADE_VENT);
	await extract(sessionId);
	const card = await cardOf(sessionId);
	const jade = await user.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect()).find(
			(i) => i.text === JADE_TEXT
		)
	);
	if (!jade) {
		throw new Error("Jade was not kept");
	}
	return { card, jadeId: jade._id, sessionId };
}

describe("once its item may not be asked about", () => {
	it("asks the mirror again once they forget the tool, and drops the tool's answer", async () => {
		const { card, toolId } = await anchoredOnWalk();
		await user.t.mutation(api.memory.remember.forget, { itemId: toolId });

		const anchor = await user.t.query(api.followUps.waiting.getAnchor, {
			cardId: card._id,
		});
		expect(anchor).toMatchObject({ kind: "mirror", question: CARD_TEXT });

		await answer(card._id, "still_here", "helped");
		const resolved = await readCard(card._id);
		expect(resolved).toMatchObject({
			status: "resolved",
			userResponse: "still_here",
		});
		expect(resolved?.anchorAnswer).toBeUndefined();
	});

	it("asks the mirror again once they correct the person", async () => {
		const { card, jadeId } = await anchoredOnJade();
		await user.t.mutation(api.memory.remember.correct, {
			itemId: jadeId,
			text: "Their sister Jade has moved to Accra.",
		});

		const anchor = await user.t.query(api.followUps.waiting.getAnchor, {
			cardId: card._id,
		});
		expect(anchor).toMatchObject({ kind: "mirror", question: card.cardText });
	});

	it("clears the anchor when memory goes off, and keeps the feeling question", async () => {
		const { card } = await anchoredOnWalk();
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		const cleared = await readCard(card._id);
		expect(cleared?.cardText).toBe(CARD_TEXT);
		expect(cleared?.anchorItemId).toBeUndefined();
		expect(cleared?.anchorKind).toBeUndefined();
		expect(cleared?.anchorQuestion).toBeUndefined();
	});
});

const readCard = (cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

describe("a follow-up about a person or other told item", () => {
	it("anchors on the session's most important told item, and asks about it", async () => {
		const { card, jadeId } = await anchoredOnJade();

		expect(card).toMatchObject({
			anchorItemId: jadeId,
			anchorKind: "told_item",
			anchorQuestion: TOLD_QUESTION,
			// Old builds, the nudge and the widget still read a feeling question.
			cardText: CARD_TEXT,
		});
		expect(
			await user.t.query(api.followUps.waiting.getAnchor, { cardId: card._id })
		).toEqual({
			answers: [
				{ answer: "better", label: "Better", response: "lighter" },
				{
					answer: "about_the_same",
					label: "About the same",
					response: "still_here",
				},
				{ answer: "harder", label: "Harder", response: "heavier" },
			],
			kind: "told_item",
			question: TOLD_QUESTION,
		});
		const [asked] = questionsAsked();
		expect(asked?.user).toContain(JADE_TEXT);
	});

	it("anchors on a fact when they told of no one", async () => {
		model.question = "How are things feeling with the new job since?";
		reply(JOB);
		const sessionId = await sessionWithFollowUp(JADE_VENT);
		await extract(sessionId);

		expect(await cardOf(sessionId)).toMatchObject({
			anchorKind: "told_item",
			anchorQuestion: "How are things feeling with the new job since?",
		});
		expect(questionsAsked()[0]?.user).toContain(JOB.text);
	});

	it("anchors on someone they told Xolace about before and talked about again", async () => {
		reply(JADE);
		await extract(
			await seedSession(user.root, user.profileId, {
				rawInput: JADE_VENT,
				state: "completed",
			})
		);
		vi.advanceTimersByTime(DAY);
		model.question = TOLD_QUESTION;
		const sessionId = await sessionWithFollowUp(
			"Still nothing from my sister Jade hasn't called in weeks, I keep checking my phone."
		);
		await extract(sessionId);

		const card = await cardOf(sessionId);
		expect(card).toMatchObject({
			anchorKind: "told_item",
			anchorQuestion: TOLD_QUESTION,
		});
		const kept = await user.root.run((ctx) =>
			ctx.db.get("memory_items", card.anchorItemId as Id<"memory_items">)
		);
		expect(kept).toMatchObject({ sightings: 2, text: JADE_TEXT });
	});

	it("never anchors on someone from another session they didn't talk about again", async () => {
		reply(JADE);
		await extract(
			await seedSession(user.root, user.profileId, {
				rawInput: JADE_VENT,
				state: "completed",
			})
		);

		reply();
		vi.advanceTimersByTime(DAY);
		const sessionId = await sessionWithFollowUp("Work was loud again.");
		await extract(sessionId);

		expect((await cardOf(sessionId)).anchorKind).toBeUndefined();
		expect(questionsAsked()).toEqual([]);
	});

	it("still anchors on a tool they said helped", async () => {
		reply(JADE, WALK_TOOL);
		const sessionId = await sessionWithFollowUp(`${JADE_VENT} ${VENT}`);
		await extract(sessionId);

		expect(await cardOf(sessionId)).toMatchObject({
			anchorKind: "tool",
			anchorQuestion: QUESTION,
		});
	});

	it("never anchors on a guess, a preference or an upcoming event", async () => {
		reply(
			{ ...JADE, origin: "inferred", quote: undefined },
			{
				importance: "high",
				origin: "stated",
				quote: "I'd rather not be asked about work",
				session: 1,
				text: "They would rather not be asked about work.",
				type: "preference",
			},
			{
				event: { date: "2026-10-08" },
				importance: "high",
				origin: "stated",
				quote: "my interview is next Thursday",
				session: 1,
				text: "They have a job interview on Thursday 8 October.",
				type: "upcoming_event",
			}
		);
		const sessionId = await sessionWithFollowUp(
			"My sister has gone quiet. I'd rather not be asked about work, my interview is next Thursday."
		);
		await extract(sessionId);

		expect((await cardOf(sessionId)).anchorKind).toBeUndefined();
		expect(questionsAsked()).toEqual([]);
	});

	it("reads only what they told Xolace: never a line resting on a guess", async () => {
		await memoryProfile();
		await anchoredOnJade();

		const [asked] = questionsAsked();
		expect(asked?.user).toContain(TOLD_LINE);
		for (const line of [GUESS_LINE, EARLIER_TOOL_LINE, MOMENT_LINE]) {
			expect(asked?.user).not.toContain(line);
		}
	});

	it.each([
		["better", "lighter"],
		["about_the_same", "still_here"],
		["harder", "heavier"],
	] as const)("%s reads as %s", async (given, response) => {
		const { card } = await anchoredOnJade();

		// An app sends the response it shows the answer as; the server's wins.
		await answer(card._id, "lighter", given);

		expect(await cardOf(card.sessionId)).toMatchObject({
			anchorAnswer: given,
			status: "resolved",
			userResponse: response,
		});
	});

	it("credits only the tool used before the answer, by how it reads", async () => {
		const { card, jadeId } = await anchoredOnJade();
		const jadeBefore = await weightOf(jadeId);
		vi.advanceTimersByTime(DAY);
		reply(WALK_TOOL);
		await extract(
			await seedSession(user.root, user.profileId, {
				rawInput: VENT,
				state: "completed",
			})
		);
		const [walk] = await toolsKept();
		const walkBefore = (walk && (await weightOf(walk._id))) ?? 0;

		await answer(card._id, "heavier", "harder");

		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "heavier", itemId: walk?._id }),
		]);
		expect(walk && (await weightOf(walk._id))).toBeCloseTo(walkBefore - 0.15);
		expect(await weightOf(jadeId)).toBe(jadeBefore);
	});

	it("credits nothing when no tool was used before the answer", async () => {
		const { card } = await anchoredOnJade();

		await answer(card._id, "lighter", "better");

		expect(await outcomes()).toEqual([]);
	});
});
