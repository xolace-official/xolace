// @vitest-environment edge-runtime
/**
 * The check-in's next step (#1108): after a not-good answer the user's own
 * tool comes first, read through the memory gate; I'll do it marks it used,
 * so a later answer credits it; and Talk opened from the check-in starts
 * knowing what it asked and the answer. Driven through the public functions,
 * with tools kept by real extraction (the model is the only stand-in; RAG is
 * the in-memory fake).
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
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import type { AnchorAnswer } from "./anchors";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));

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

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** They said the walk helped when work got loud. */
const WALK = {
	importance: "medium",
	origin: "stated",
	quote: "I went for a walk round the block and it really helped",
	session: 1,
	text: "A walk round the block helps them when work gets loud.",
	tool: {
		how_to_tell: "you come back calmer",
		name: "your walk round the block",
		steps: ["Step outside", "Walk once round the block"],
		when_to_use: "when work gets loud",
	},
	type: "tool",
};

/** They said box breathing helped when panic hit before an exam. */
const BREATHING = {
	importance: "medium",
	origin: "stated",
	quote: "breathing in fours got me through the exam panic",
	session: 1,
	text: "Box breathing helps them through exam panic.",
	tool: {
		how_to_tell: "your chest loosens",
		name: "the box breathing",
		steps: ["Breathe in for four", "Hold for four", "Breathe out for four"],
		when_to_use: "when your chest gets tight with exam panic",
	},
	type: "tool",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	store.clear();
	model.reply = '{"items":[]}';
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** A finished session, as the mirror pipeline leaves it. */
async function finished(
	mirrorText: string,
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText,
		rawInput: mirrorText,
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {});
	return sessionId;
}

/** A tool they told in a session of its own, extracted and kept. */
async function told(
	proposed: Record<string, unknown>
): Promise<Id<"memory_items">> {
	model.reply = JSON.stringify({ items: [proposed] });
	const sessionId = await finished(String(proposed.quote));
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	model.reply = '{"items":[]}';
	vi.advanceTimersByTime(MINUTE);
	const tool = (await remembered()).find((i) => i.text === proposed.text);
	if (!tool) {
		throw new Error("the tool was not kept");
	}
	return tool.id;
}

/** Their newest items, as extraction kept them. */
const remembered = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect())
			.filter((i) => i.latest)
			.map((i) => ({ id: i._id, text: i.text }))
	);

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

/** A check-in about whether the walk helped. */
const walkCheckIn = (sessionId: Id<"sessions">, walk: Id<"memory_items">) =>
	cardFor(sessionId, {
		anchorItemId: walk,
		anchorKind: "tool",
		anchorQuestion: "Did your walk round the block help?",
	});

/** Show the check-in in the app, and let what it scheduled run. */
async function show(cardId: Id<"follow_up_cards">) {
	await user.t.mutation(api.followUps.markShown, { cardId });
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

/** Answer a check-in in the app, and let what it scheduled run. */
async function answer(
	cardId: Id<"follow_up_cards">,
	response: Doc<"follow_up_cards">["userResponse"] & string,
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

const nextStep = (cardId: Id<"follow_up_cards">, picked: AnchorAnswer) =>
	user.t.query(api.followUps.nextStep.get, { answer: picked, cardId });

const offered = async (cardId: Id<"follow_up_cards">, picked: AnchorAnswer) =>
	(await nextStep(cardId, picked))?.tool?.name;

const card = (cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

const memoryOff = async () => {
	await user.t.mutation(api.preferences.update, {
		personalMemoryEnabled: false,
	});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
};

describe("the tool a not-good answer offers", () => {
	it("is the told tool that fits what the check-in is about, with its sheet", async () => {
		await told(WALK);
		const breathing = await told(BREATHING);
		const sessionId = await finished(
			"Your chest got tight with exam panic again."
		);
		const cardId = await cardFor(sessionId);

		await show(cardId);

		expect((await card(cardId))?.fittingTools?.[0]).toBe(breathing);
		expect(await nextStep(cardId, "still_here")).toEqual({
			tool: {
				askedAbout: false,
				howToTell: "your chest loosens",
				id: breathing,
				name: "the box breathing",
				quote: "breathing in fours got me through the exam panic",
				steps: ["Breathe in for four", "Hold for four", "Breathe out for four"],
				whenToUse: "when your chest gets tight with exam panic",
			},
		});
		expect(await offered(cardId, "heavier")).toBe("the box breathing");
	});

	it("on a tool check-in: the next best after Not this time, the same one after Didn't get to it", async () => {
		const walk = await told(WALK);
		await told(BREATHING);
		const cardId = await walkCheckIn(await finished("Work got loud."), walk);
		await show(cardId);

		expect(await offered(cardId, "not_this_time")).toBe("the box breathing");
		expect(await nextStep(cardId, "didnt_get_to_it")).toMatchObject({
			tool: { askedAbout: true, id: walk, name: "your walk round the block" },
		});
	});

	it("leads with Talk when the tool that didn't help is their only one, and is none after a good answer", async () => {
		const walk = await told(WALK);
		await told(BREATHING);
		const cardId = await walkCheckIn(await finished("Work got loud."), walk);

		expect(await offered(cardId, "not_this_time")).toBe("the box breathing");
		await user.root.run(async (ctx) => {
			const others = (await ctx.db.query("memory_items").collect()).filter(
				(i) => i._id !== walk
			);
			for (const item of others) {
				await ctx.db.patch("memory_items", item._id, { status: "declined" });
			}
		});
		// Nothing but the tool asked about: no tool, Talk it through still leads.
		expect(await nextStep(cardId, "not_this_time")).toEqual({});
		// Didn't get to it still offers the walk again.
		expect(await offered(cardId, "didnt_get_to_it")).toBe(
			"your walk round the block"
		);
		expect(await nextStep(cardId, "helped")).toBeNull();
		expect(await nextStep(cardId, "a_little")).toBeNull();
		// A mirror's answer, on a check-in about the walk: the mirror's next
		// step, never the walk not helping.
		expect(await nextStep(cardId, "heavier")).toMatchObject({
			tool: { askedAbout: false, id: walk },
		});
	});

	it("after a feeling answer on a tool check-in (Telegram before the reveal) is the mirror's", async () => {
		const walk = await told(WALK);
		const breathing = await told(BREATHING);
		const cardId = await walkCheckIn(await finished("Work got loud."), walk);
		await show(cardId);
		// Tapped Got heavier before What was this about?: no anchor answer.
		await answer(cardId, "heavier");
		expect((await card(cardId))?.anchorAnswer).toBeUndefined();

		const step = await nextStep(cardId, "heavier");
		expect(step?.tool?.askedAbout).toBe(false);
		expect([walk, breathing]).toContain(step?.tool?.id);
		// Read as the app opens it from Telegram's link.
		const answered = await user.t.query(api.followUps.waiting.getAnswered, {
			cardId,
		});
		expect(answered?.answer.answer).toBe("heavier");
		expect(answered?.card.anchor.kind).toBe("mirror");
	});

	it("is fitted without the question of an anchor they forgot since", async () => {
		const walk = await told(WALK);
		await told(BREATHING);
		const cardId = await walkCheckIn(await finished("Work got loud."), walk);
		const fitText = async () =>
			(
				await user.root.query(internal.followUps.nextStep.fitInput, {
					cardId,
				})
			)?.text;
		expect(await fitText()).toContain("Did your walk round the block help?");

		// Forgotten, as `forgetItems` marks it; the card keeps its question.
		await user.root.run(async (ctx) => {
			const forgetId = await ctx.db.insert("memory_forgets", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				itemIds: [walk],
				purgeAt: Date.now() + 7 * DAY,
				sessionIds: [],
				text: WALK.text,
			});
			await ctx.db.patch("memory_items", walk, { forgetId });
		});

		const text = await fitText();
		expect(text).toBeDefined();
		expect(text).not.toContain("walk");
	});

	it("is none on an acute check-in, after a crisis session, or with memory off", async () => {
		await told(WALK);
		const acute = await cardFor(await finished("It was a lot."), {
			tier: "acute",
		});
		const crisis = await cardFor(
			await finished("It was a lot.", { safeguardLevel: "crisis" })
		);
		const ordinary = await cardFor(await finished("It was a lot."));
		expect(await offered(ordinary, "still_here")).toBe(
			"your walk round the block"
		);

		expect(await nextStep(acute, "still_here")).toBeNull();
		expect(await nextStep(crisis, "still_here")).toBeNull();
		await memoryOff();
		expect(await nextStep(ordinary, "still_here")).toBeNull();
	});

	it("is never a tool they declined, nor one Xolace only guessed at", async () => {
		const walk = await told(WALK);
		// Xolace's guess: it seems to help, they never said so.
		await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				importance: 0.9,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "inferred",
				sightings: 1,
				source: { kind: "user" },
				status: "suggested",
				text: "Box breathing seems to help them through exam panic.",
				tool: { steps: [], whenToUse: "exam panic" },
				type: "tool",
				version: 1,
			})
		);
		const cardId = await cardFor(await finished("Exam panic again."));
		await show(cardId);
		expect(await offered(cardId, "still_here")).toBe(
			"your walk round the block"
		);

		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", walk, { status: "declined" })
		);
		expect(await nextStep(cardId, "still_here")).toBeNull();
	});

	it("is none for someone else's check-in", async () => {
		await told(WALK);
		const cardId = await cardFor(await finished("It was a lot."));
		const other = await asNewUser(2, user.root);
		expect(
			await other.t.query(api.followUps.nextStep.get, {
				answer: "still_here",
				cardId,
			})
		).toBeNull();
	});
});

const outcomes = () =>
	user.root.run((ctx) => ctx.db.query("memory_outcome_events").collect());

const toolDoc = (id: Id<"memory_items">) =>
	user.root.run((ctx) => ctx.db.get("memory_items", id));

describe("I'll do it", () => {
	it("marks the tool used now, and the next check-in's answer credits it, once", async () => {
		const breathing = await told(BREATHING);
		const first = await cardFor(await finished("Exam panic again."));
		await answer(first, "still_here");

		expect(
			await user.t.mutation(api.followUps.nextStep.startTool, {
				cardId: first,
				toolId: breathing,
			})
		).toBe("started");
		const startedAt = Date.now();
		expect((await toolDoc(breathing))?.usedAt).toBe(startedAt);
		expect((await card(first))?.toolStarted).toEqual({
			at: startedAt,
			itemId: breathing,
		});
		const before = (await toolDoc(breathing))?.importance ?? 0;

		// Two days on, a session that tells no tool, and its check-in.
		vi.advanceTimersByTime(2 * DAY);
		const second = await cardFor(await finished("Still the exams."));
		await answer(second, "lighter");

		expect(await outcomes()).toEqual([
			expect.objectContaining({
				answer: "lighter",
				cardId: second,
				itemId: breathing,
			}),
		]);
		expect((await toolDoc(breathing))?.importance).toBeGreaterThan(before);
		expect((await card(first))?.toolStarted?.creditedAt).toBeDefined();

		// The check-in after that credits it no more.
		vi.advanceTimersByTime(DAY);
		await answer(await cardFor(await finished("Exams again.")), "heavier");
		expect(await outcomes()).toHaveLength(1);
	});

	it("leaves the start unspent when another tool used since takes the credit", async () => {
		const breathing = await told(BREATHING);
		const walk = await told(WALK);
		const first = await cardFor(await finished("Exam panic again."));
		await answer(first, "still_here");
		await user.t.mutation(api.followUps.nextStep.startTool, {
			cardId: first,
			toolId: breathing,
		});

		// A day on they walk instead: the walk is the tool last used.
		vi.advanceTimersByTime(DAY);
		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", walk, { usedAt: Date.now() })
		);
		vi.advanceTimersByTime(DAY);
		await answer(await cardFor(await finished("Still the exams.")), "lighter");

		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "lighter", itemId: walk }),
		]);
		expect((await card(first))?.toolStarted?.creditedAt).toBeUndefined();
	});

	it("is credited by no answer more than a week on", async () => {
		const breathing = await told(BREATHING);
		const first = await cardFor(await finished("Exam panic again."));
		await answer(first, "still_here");
		await user.t.mutation(api.followUps.nextStep.startTool, {
			cardId: first,
			toolId: breathing,
		});

		vi.advanceTimersByTime(8 * DAY);
		await answer(await cardFor(await finished("Still the exams.")), "lighter");
		expect(await outcomes()).toEqual([]);
	});

	it("is refused before the answer, on an acute check-in or crisis session, and with memory off", async () => {
		const breathing = await told(BREATHING);
		const start = (cardId: Id<"follow_up_cards">) =>
			user.t.mutation(api.followUps.nextStep.startTool, {
				cardId,
				toolId: breathing,
			});
		const unanswered = await cardFor(await finished("Exam panic."));
		const acute = await cardFor(await finished("It was a lot."), {
			tier: "acute",
		});
		const crisis = await cardFor(
			await finished("It was a lot.", { safeguardLevel: "crisis" })
		);
		const ordinary = await cardFor(await finished("Exam panic."));
		for (const cardId of [acute, crisis, ordinary]) {
			await answer(cardId, "still_here");
		}

		expect(await start(unanswered)).toBe("refused");
		expect(await start(acute)).toBe("refused");
		expect(await start(crisis)).toBe("refused");
		await memoryOff();
		expect(await start(ordinary)).toBe("refused");
		expect((await card(ordinary))?.toolStarted).toBeUndefined();
	});

	it("is refused on someone else's check-in, and for someone else's tool", async () => {
		const breathing = await told(BREATHING);
		const mine = await cardFor(await finished("Exam panic."));
		await answer(mine, "still_here");
		const usedAt = (await toolDoc(breathing))?.usedAt;
		const other = await asNewUser(2, user.root);

		expect(
			await other.t.mutation(api.followUps.nextStep.startTool, {
				cardId: mine,
				toolId: breathing,
			})
		).toBe("refused");
		expect((await card(mine))?.toolStarted).toBeUndefined();
		expect((await toolDoc(breathing))?.usedAt).toBe(usedAt);

		// Their own answered check-in, with the first user's tool.
		const theirSession = await seedSession(user.root, other.profileId, {
			mirrorText: "Exam panic.",
			rawInput: "Exam panic.",
			state: "completed",
		});
		await seedMetadata(user.root, theirSession, other.profileId, {});
		const theirs = await user.root.run((ctx) =>
			ctx.db.insert("follow_up_cards", {
				cardText: "How's it sitting now?",
				createdAt: Date.now(),
				emotionalProfileId: other.profileId,
				escalationDerived: false,
				sessionId: theirSession,
				status: "shown",
				tier: "standard",
				workflowId: "wf2" as WorkflowId,
			})
		);
		await other.t.mutation(api.followUps.resolveCard, {
			cardId: theirs,
			response: "still_here",
		});
		expect((await card(theirs))?.status).toBe("resolved");

		expect(
			await other.t.mutation(api.followUps.nextStep.startTool, {
				cardId: theirs,
				toolId: breathing,
			})
		).toBe("refused");
		expect((await card(theirs))?.toolStarted).toBeUndefined();
		expect((await toolDoc(breathing))?.usedAt).toBe(usedAt);
	});

	it("goes with the check-in's anchor when memory is turned off", async () => {
		const breathing = await told(BREATHING);
		const cardId = await cardFor(await finished("Exam panic again."));
		await show(cardId);
		await answer(cardId, "still_here");
		await user.t.mutation(api.followUps.nextStep.startTool, {
			cardId,
			toolId: breathing,
		});
		// Written, so what follows is clearing, not never writing.
		const before = await card(cardId);
		expect(before?.toolStarted).toBeDefined();
		expect(before?.fittingTools).toBeDefined();

		vi.advanceTimersByTime(MINUTE);
		await memoryOff();
		const after = await card(cardId);
		// The check-in stays; only what memory added goes.
		expect(after?._id).toBe(cardId);
		expect(after?.toolStarted).toBeUndefined();
		expect(after?.fittingTools).toBeUndefined();
	});
});

const talkFrom = async (checkIn: Id<"follow_up_cards">) => {
	const { sessionId } = await user.t.mutation(internal.talk.session.start, {
		checkIn,
		secret: crypto.randomUUID(),
		startedAt: Date.now(),
	});
	const talk = await user.root.run((ctx) => ctx.db.get("sessions", sessionId));
	// Gives its reserved time back, for the next.
	await user.root.mutation(internal.talk.session.abandon, { sessionId });
	return talk?.talkMemory;
};

describe("Talk it through", () => {
	it("starts knowing what the check-in asked and what they answered", async () => {
		const walk = await told(WALK);
		const cardId = await walkCheckIn(await finished("Work got loud."), walk);
		await answer(cardId, "still_here", "not_this_time");

		const memory = await talkFrom(cardId);
		expect(memory).toContain(
			'It asked them: "Did your walk round the block help?"'
		);
		expect(memory).toContain('They answered: "Not this time"');
	});

	it("carries the feeling question of a check-in on the mirror", async () => {
		const cardId = await cardFor(await finished("It was a lot."));
		await answer(cardId, "heavier", "heavier");

		const memory = await talkFrom(cardId);
		expect(memory).toContain('It asked them: "How\'s it sitting now?"');
		expect(memory).toContain('They answered: "Got heavier"');
	});

	it("carries nothing of someone else's check-in", async () => {
		const cardId = await cardFor(await finished("It was a lot."));
		await answer(cardId, "heavier", "heavier");
		const other = await asNewUser(2, user.root);

		const { sessionId } = await other.t.mutation(internal.talk.session.start, {
			checkIn: cardId,
			secret: crypto.randomUUID(),
			startedAt: Date.now(),
		});
		const talk = await user.root.run((ctx) =>
			ctx.db.get("sessions", sessionId)
		);
		expect(talk?.talkMemory ?? "").not.toContain("check-in");
		expect(talk?.talkMemory ?? "").not.toContain("Got heavier");
	});

	it("carries nothing of an anchor no longer theirs, of an unanswered check-in, or with memory off", async () => {
		const walk = await told(WALK);
		const forgotten = await walkCheckIn(await finished("Work got loud."), walk);
		await answer(forgotten, "still_here", "not_this_time");
		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", walk, { status: "declined" })
		);
		expect(await talkFrom(forgotten)).not.toContain("check-in");

		const unanswered = await cardFor(await finished("It was a lot."));
		expect(await talkFrom(unanswered)).not.toContain("check-in");

		const mirror = await cardFor(await finished("It was a lot."));
		await answer(mirror, "heavier", "heavier");
		await memoryOff();
		expect(await talkFrom(mirror)).not.toContain("check-in");
	});
});
