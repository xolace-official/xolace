// @vitest-environment edge-runtime
/**
 * What helped? (#1109): after a good answer the check-in offers the user's
 * own told tools, and a pick credits exactly that tool; their own words go
 * to memory as told, and Undo forgets exactly what they kept. Driven
 * through the public functions, with tools kept by real extraction (the
 * model is the only stand-in; RAG is the in-memory fake).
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

const MEMORY_OR_CHECK_IN_NOTE = /memory|checkInNote/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));

/** The forget workflow only starts here: Undo's forget is what is checked. */
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	let started = 0;
	class WorkflowManager extends real.WorkflowManager {
		start = () => {
			started += 1;
			return Promise.resolve(`wf_${started}` as never);
		};
	}
	return { ...real, WorkflowManager };
});

/** What the model "returns", and the words it was asked to read. */
const model = vi.hoisted(() => ({ asked: [] as string[], reply: "" }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (request: { messages: { content: string }[] }) => {
				model.asked.push(request.messages.map((m) => m.content).join("\n"));
				return Promise.resolve({
					content: [{ text: model.reply, type: "text" }],
					id: "msg_1",
					usage: { input_tokens: 1200, output_tokens: 300 },
				});
			},
		},
	}),
}));

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NOTHING = '{"items":[]}';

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

/** What they type under What helped?, and the tool extraction finds in it. */
const CALL_WORDS = "Calling my sister Ama on the way home";
const CALL = {
	importance: "medium",
	origin: "stated",
	quote: "Calling my sister Ama",
	session: 1,
	text: "Calling their sister Ama helps them come down after a hard day.",
	tool: {
		how_to_tell: "you feel less alone",
		name: "calling your sister Ama",
		steps: ["Call Ama on the way home"],
		when_to_use: "after a hard day",
	},
	type: "tool",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.asked = [];
	model.reply = NOTHING;
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const settle = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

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
	await settle();
	model.reply = NOTHING;
	vi.advanceTimersByTime(MINUTE);
	const tool = (await items()).find((i) => i.text === proposed.text);
	if (!tool) {
		throw new Error("the tool was not kept");
	}
	return tool._id;
}

/** Every memory item, newest version or not. */
const items = () =>
	user.root.run((ctx) => ctx.db.query("memory_items").collect());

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

/** A check-in about an interview whose day is over: it asks how it went. */
async function interviewCheckIn(): Promise<Id<"follow_up_cards">> {
	const sessionId = await finished("My interview is on Thursday.");
	const interview = await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			event: { date: "2026-10-01" },
			expiresAt: Date.now() + 30 * DAY,
			importance: 0.8,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			quote: "My interview is on Thursday",
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text: "They have a job interview on Thursday 1 October.",
			type: "upcoming_event",
			version: 1,
		})
	);
	return await cardFor(sessionId, {
		anchorDate: "2026-10-01",
		anchorItemId: interview,
		anchorKind: "event",
		anchorQuestion: "How are you feeling about the interview?",
		anchorQuestionAfter: "How did the interview go?",
	});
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
	await settle();
}

const helped = (
	cardId: Id<"follow_up_cards">,
	given: AnchorAnswer,
	as: SeededUser = user
) => as.t.query(api.followUps.whatHelped.get, { answer: given, cardId });

const choices = async (cardId: Id<"follow_up_cards">, given: AnchorAnswer) =>
	(await helped(cardId, given))?.tools.map((t) => t.name);

const pick = (
	cardId: Id<"follow_up_cards">,
	toolId: Id<"memory_items">,
	as: SeededUser = user
) => as.t.mutation(api.followUps.whatHelped.pick, { cardId, toolId });

/** Something else…: their words, and the read they send memory. */
async function tell(cardId: Id<"follow_up_cards">, text: string) {
	const sent = await user.t.mutation(api.followUps.whatHelped.tell, {
		cardId,
		shareRequested: false,
		text,
	});
	await settle();
	return sent;
}

const card = (cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

const outcomes = () =>
	user.root.run((ctx) => ctx.db.query("memory_outcome_events").collect());

const weightOf = async (id: Id<"memory_items">) =>
	(await user.root.run((ctx) => ctx.db.get("memory_items", id)))?.importance;

/** Make a tool the one used last, as a session that told it again would. */
const usedNow = (id: Id<"memory_items">) =>
	user.root.run((ctx) =>
		ctx.db.patch("memory_items", id, { usedAt: Date.now() })
	);

/** What Xolace remembers, as its screen lists it. */
const onScreen = async () =>
	(await user.t.query(api.memory.remember.list, {})).items.map((i) => i.text);

const memoryOff = async () => {
	await user.t.mutation(api.preferences.update, {
		personalMemoryEnabled: false,
	});
	await settle();
};

describe("What helped?'s choices", () => {
	it("are their named, told tools after a good answer, the best fit first", async () => {
		const walk = await told(WALK);
		const breathing = await told(BREATHING);
		const cardId = await cardFor(await finished("Exam panic again."), {
			fittingTools: [breathing, walk],
		});

		expect(await helped(cardId, "lighter")).toEqual({
			learns: true,
			told: false,
			tools: [
				{ id: breathing, name: "the box breathing" },
				{ id: walk, name: "your walk round the block" },
			],
		});
		// What got you there? offers the same.
		expect(await choices(cardId, "processed")).toEqual([
			"the box breathing",
			"your walk round the block",
		]);
		// After It went well, on a check-in about an event.
		expect(await choices(await interviewCheckIn(), "went_well")).toHaveLength(
			2
		);
		// Never after an answer that isn't good.
		expect(await helped(cardId, "still_here")).toBeNull();
		expect(await helped(cardId, "heavier")).toBeNull();
	});

	it("are none on a tool check-in, whose answer said what helped; their words still go to memory", async () => {
		const walk = await told(WALK);
		await told(BREATHING);
		const cardId = await cardFor(await finished("Work got loud."), {
			anchorItemId: walk,
			anchorKind: "tool",
			anchorQuestion: "Did your walk round the block help?",
		});
		expect(await helped(cardId, "helped")).toEqual({
			learns: true,
			told: false,
			tools: [],
		});
	});

	it("are nothing for an acute check-in, a crisis session, memory off, or someone else", async () => {
		await told(WALK);
		const acute = await cardFor(await finished("It was a lot."), {
			tier: "acute",
		});
		const crisis = await cardFor(
			await finished("It was a lot.", { safeguardLevel: "crisis" })
		);
		const ordinary = await cardFor(await finished("It was a lot."));
		expect(await choices(ordinary, "lighter")).toEqual([
			"your walk round the block",
		]);

		expect(await helped(acute, "lighter")).toBeNull();
		expect(await helped(crisis, "lighter")).toBeNull();
		expect(
			await helped(ordinary, "lighter", await asNewUser(2, user.root))
		).toBeNull();
		await memoryOff();
		expect(await helped(ordinary, "lighter")).toBeNull();
	});
});

describe("a pick", () => {
	it("credits exactly the tool picked, taking the answer's credit off the tool used last", async () => {
		const walk = await told(WALK);
		const breathing = await told(BREATHING);
		const walkWeight = await weightOf(walk);
		const breathingWeight = (await weightOf(breathing)) ?? 0;
		const cardId = await cardFor(await finished("Exam panic again."));
		// The walk is the tool used last: the answer's guess credits it.
		await usedNow(walk);
		await answer(cardId, "lighter", "lighter");
		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "lighter", itemId: walk }),
		]);

		expect(await pick(cardId, breathing)).toBe("picked");

		expect(await outcomes()).toEqual([
			expect.objectContaining({
				answer: "lighter",
				cardId,
				itemId: breathing,
			}),
		]);
		expect(await weightOf(walk)).toBe(walkWeight);
		expect(await weightOf(breathing)).toBeCloseTo(breathingWeight + 0.1);
		expect((await helped(cardId, "lighter"))?.picked).toEqual({
			id: breathing,
			name: "the box breathing",
		});
		// The same pick again changes nothing; another is refused until Undo.
		expect(await pick(cardId, breathing)).toBe("picked");
		expect(await pick(cardId, walk)).toBe("refused");
		expect(await outcomes()).toHaveLength(1);
		expect(await weightOf(breathing)).toBeCloseTo(breathingWeight + 0.1);
	});

	it("is undone: the guess's credit comes back, and another may be picked", async () => {
		const walk = await told(WALK);
		const breathing = await told(BREATHING);
		const walkWeight = (await weightOf(walk)) ?? 0;
		const breathingWeight = await weightOf(breathing);
		const cardId = await cardFor(await finished("Exam panic again."));
		await usedNow(walk);
		await answer(cardId, "lighter", "lighter");
		await pick(cardId, breathing);

		await user.t.mutation(api.followUps.whatHelped.undoPick, { cardId });

		expect(await outcomes()).toEqual([
			expect.objectContaining({ itemId: walk }),
		]);
		expect(await weightOf(walk)).toBeCloseTo(walkWeight + 0.1);
		expect(await weightOf(breathing)).toBe(breathingWeight);
		expect((await helped(cardId, "lighter"))?.picked).toBeUndefined();
		// The card keeps which pick was undone, for the admin memory view.
		expect((await card(cardId))?.helpedPickUndone).toEqual({
			at: Date.now(),
			itemId: breathing,
		});
		expect(await pick(cardId, walk)).toBe("picked");
		expect(await outcomes()).toHaveLength(1);
	});

	it("is undone to the guess it replaced, though that tool was used again since", async () => {
		const walk = await told(WALK);
		const breathing = await told(BREATHING);
		const walkWeight = (await weightOf(walk)) ?? 0;
		const breathingWeight = await weightOf(breathing);
		const cardId = await cardFor(await finished("Exam panic again."));
		await usedNow(walk);
		await answer(cardId, "lighter", "lighter");
		await pick(cardId, breathing);
		// A later session tells the walk again: it is no longer used last
		// before the answer, so a new guess would credit nothing.
		vi.advanceTimersByTime(DAY);
		await usedNow(walk);

		await user.t.mutation(api.followUps.whatHelped.undoPick, { cardId });

		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "lighter", cardId, itemId: walk }),
		]);
		expect(await weightOf(walk)).toBeCloseTo(walkWeight + 0.1);
		expect(await weightOf(breathing)).toBe(breathingWeight);
	});

	it("is undone to no credit once the guess it replaced is forgotten", async () => {
		const walk = await told(WALK);
		const breathing = await told(BREATHING);
		const breathingWeight = await weightOf(breathing);
		const cardId = await cardFor(await finished("Exam panic again."));
		await usedNow(walk);
		await answer(cardId, "lighter", "lighter");
		await pick(cardId, breathing);
		await user.t.mutation(api.memory.remember.forget, { itemId: walk });

		await user.t.mutation(api.followUps.whatHelped.undoPick, { cardId });

		expect(await outcomes()).toEqual([]);
		expect(await weightOf(breathing)).toBe(breathingWeight);
	});

	it("is not offered, and refused, where the answer's credit came before #1109: it stands", async () => {
		const walk = await told(WALK);
		const breathing = await told(BREATHING);
		const cardId = await cardFor(await finished("Exam panic again."));
		await usedNow(walk);
		await answer(cardId, "lighter", "lighter");
		// An event from before #1109 has no weight to go back to.
		const [given] = await outcomes();
		await user.root.run((ctx) =>
			ctx.db.patch("memory_outcome_events", given._id, {
				weightBefore: undefined,
			})
		);
		const walkWeight = await weightOf(walk);
		const breathingWeight = await weightOf(breathing);

		expect(await helped(cardId, "lighter")).toEqual({
			learns: true,
			told: false,
			tools: [],
		});
		expect(await pick(cardId, breathing)).toBe("refused");

		expect((await card(cardId))?.helpedPick).toBeUndefined();
		expect(await outcomes()).toEqual([
			expect.objectContaining({ _id: given._id, itemId: walk }),
		]);
		expect(await weightOf(walk)).toBe(walkWeight);
		expect(await weightOf(breathing)).toBe(breathingWeight);
	});

	it("after I worked through it credits as lighter, where the answer alone credits nothing", async () => {
		const breathing = await told(BREATHING);
		const before = (await weightOf(breathing)) ?? 0;
		const cardId = await cardFor(await finished("Exam panic again."));
		await usedNow(breathing);
		await answer(cardId, "processed", "processed");
		expect(await outcomes()).toEqual([]);

		await pick(cardId, breathing);

		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "lighter", itemId: breathing }),
		]);
		expect(await weightOf(breathing)).toBeCloseTo(before + 0.1);
	});

	it("after It went well on an event check-in, credits the tool picked", async () => {
		const walk = await told(WALK);
		const cardId = await interviewCheckIn();
		await answer(cardId, "lighter", "went_well");

		expect(await pick(cardId, walk)).toBe("picked");
		expect(await outcomes()).toEqual([
			expect.objectContaining({ answer: "lighter", cardId, itemId: walk }),
		]);
	});

	it("gives back the I'll do it the guess spent, when the credit moves", async () => {
		const breathing = await told(BREATHING);
		const walk = await told(WALK);
		const first = await cardFor(await finished("Exam panic again."));
		await answer(first, "still_here", "still_here");
		await user.t.mutation(api.followUps.nextStep.startTool, {
			cardId: first,
			toolId: breathing,
		});
		vi.advanceTimersByTime(DAY);
		const second = await cardFor(await finished("Still the exams."));
		await answer(second, "lighter", "lighter");
		expect((await card(first))?.toolStarted?.creditedAt).toBeDefined();

		await pick(second, walk);

		expect(await outcomes()).toEqual([
			expect.objectContaining({ cardId: second, itemId: walk }),
		]);
		expect((await card(first))?.toolStarted?.creditedAt).toBeUndefined();

		// Undo gives the guess back, and it spends the I'll do it again.
		await user.t.mutation(api.followUps.whatHelped.undoPick, {
			cardId: second,
		});

		expect(await outcomes()).toEqual([
			expect.objectContaining({
				cardId: second,
				itemId: breathing,
				startedCardId: first,
			}),
		]);
		expect((await card(first))?.toolStarted?.creditedAt).toBeDefined();
	});

	it("is refused before a good answer, on an acute or crisis check-in, and with memory off", async () => {
		const walk = await told(WALK);
		const unanswered = await cardFor(await finished("Work got loud."));
		const heavier = await cardFor(await finished("Work got loud."));
		const acute = await cardFor(await finished("It was a lot."), {
			tier: "acute",
		});
		const crisis = await cardFor(
			await finished("It was a lot.", { safeguardLevel: "crisis" })
		);
		const ordinary = await cardFor(await finished("Work got loud."));
		await answer(heavier, "heavier", "heavier");
		for (const cardId of [acute, crisis, ordinary]) {
			await answer(cardId, "lighter", "lighter");
		}

		for (const cardId of [unanswered, heavier, acute, crisis]) {
			expect(await pick(cardId, walk)).toBe("refused");
		}
		await memoryOff();
		expect(await pick(ordinary, walk)).toBe("refused");
		expect(await outcomes()).toEqual([]);
	});

	it("is refused for someone else's check-in, someone else's tool, a guess, or on a tool check-in", async () => {
		const walk = await told(WALK);
		const mine = await cardFor(await finished("Work got loud."));
		await answer(mine, "lighter", "lighter");
		const other = await asNewUser(2, user.root);
		// Their own tool, which isn't mine to pick.
		const theirs = await other.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: other.profileId,
				importance: 0.9,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Swimming helps them.",
				tool: { name: "your swim", steps: [], whenToUse: "always" },
				type: "tool",
				version: 1,
			})
		);
		// Xolace's guess: it seems to help, they never said so.
		const guess = await user.root.run((ctx) =>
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
				text: "Music seems to help them.",
				tool: { name: "your music", steps: [], whenToUse: "always" },
				type: "tool",
				version: 1,
			})
		);
		const toolCheckIn = await cardFor(await finished("Work got loud."), {
			anchorItemId: walk,
			anchorKind: "tool",
			anchorQuestion: "Did your walk round the block help?",
		});
		await answer(toolCheckIn, "lighter", "helped");
		const credited = await outcomes();

		expect(await pick(mine, walk, other)).toBe("refused");
		expect(await pick(mine, theirs)).toBe("refused");
		expect(await pick(mine, guess)).toBe("refused");
		expect(await pick(toolCheckIn, walk)).toBe("refused");
		expect((await card(mine))?.helpedPick).toBeUndefined();
		expect(await outcomes()).toEqual(credited);
	});
});

describe("their own words", () => {
	it("reach extraction as told words, and a tool they name is kept as stated", async () => {
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		model.reply = JSON.stringify({ items: [CALL] });

		expect(await tell(cardId, `  ${CALL_WORDS}  `)).toBe("learning");

		expect(model.asked.at(-1)).toContain(CALL_WORDS);
		expect(model.asked.at(-1)).toContain('asked "What helped?"');
		const kept = (await items()).find((i) => i.text === CALL.text);
		expect(kept).toMatchObject({
			origin: "stated",
			quote: "Calling my sister Ama",
			tool: { name: "calling your sister Ama" },
			type: "tool",
		});
		expect((await card(cardId))?.helpedNote?.kept).toEqual([kept?._id]);
		expect(await helped(cardId, "lighter")).toMatchObject({
			kept: { name: "calling your sister Ama" },
			told: true,
		});
		expect(await onScreen()).toContain(CALL.text);
		// Saved as the check-in's "what helped?", as before.
		const response = await user.t.query(api.followUpResponses.getForCard, {
			cardId,
		});
		expect(response?.reflectionText).toBe(CALL_WORDS);
	});

	it("after I worked through it are read as What got you there?", async () => {
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "processed", "processed");
		await tell(cardId, "Writing it all down");
		expect(model.asked.at(-1)).toContain('asked "What got you there?"');
	});

	it("show nothing when extraction keeps nothing, with no error", async () => {
		const errors = vi.spyOn(console, "error");
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");

		expect(await tell(cardId, "Not sure, it just passed")).toBe("learning");

		expect((await card(cardId))?.helpedNote?.kept).toEqual([]);
		expect((await helped(cardId, "lighter"))?.kept).toBeUndefined();
		// Nothing about the note failed (sign-up's own channels may complain).
		expect(
			errors.mock.calls.filter((call) =>
				MEMORY_OR_CHECK_IN_NOTE.test(String(call[0]))
			)
		).toEqual([]);
		errors.mockRestore();
	});

	it("never take back the tool check-in's credit, nor credit the tool they name", async () => {
		const walk = await told(WALK);
		const cardId = await cardFor(await finished("Work got loud."), {
			anchorItemId: walk,
			anchorKind: "tool",
			anchorQuestion: "Did your walk round the block help?",
		});
		await answer(cardId, "lighter", "helped");
		const credited = await outcomes();
		expect(credited).toEqual([expect.objectContaining({ itemId: walk })]);
		model.reply = JSON.stringify({ items: [CALL] });

		await tell(cardId, CALL_WORDS);

		expect(await outcomes()).toEqual(credited);
		const call = (await items()).find((i) => i.text === CALL.text);
		expect(call?.importance).toBe(0.6);
	});

	it("never reach memory from an acute check-in, a crisis session, an elevated Talk, or with memory off", async () => {
		const acute = await cardFor(await finished("It was a lot."), {
			tier: "acute",
		});
		const crisis = await cardFor(
			await finished("It was a lot.", { safeguardLevel: "crisis" })
		);
		const elevated = await cardFor(
			await finished("It was a lot.", {
				entryType: "talk",
				safeguardLevel: "elevated",
			})
		);
		const ordinary = await cardFor(await finished("Work got loud."));
		for (const cardId of [acute, crisis, elevated, ordinary]) {
			await answer(cardId, "lighter", "lighter");
		}
		model.asked = [];
		model.reply = JSON.stringify({ items: [CALL] });

		// Memory is on: the check-in alone keeps their words from it.
		for (const cardId of [acute, crisis, elevated]) {
			expect(await tell(cardId, CALL_WORDS)).toBe("saved");
			expect((await card(cardId))?.helpedNote).toBeUndefined();
		}
		expect(model.asked).toEqual([]);
		await memoryOff();
		expect(await tell(ordinary, CALL_WORDS)).toBe("saved");
		expect((await card(ordinary))?.helpedNote).toBeUndefined();
		expect(model.asked).toEqual([]);
		expect((await items()).some((i) => i.text === CALL.text)).toBe(false);
	});

	it("go once per check-in, capped in length, and only once it is answered", async () => {
		const unanswered = await cardFor(await finished("Work got loud."));
		expect(await tell(unanswered, CALL_WORDS)).toBe("refused");
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		await expect(tell(cardId, "x".repeat(501))).rejects.toThrow();
		expect(await tell(cardId, "   ")).toBe("refused");

		expect(await tell(cardId, CALL_WORDS)).toBe("learning");
		expect(await tell(cardId, "Something else again")).toBe("refused");
		const response = await user.t.query(api.followUpResponses.getForCard, {
			cardId,
		});
		expect(response?.reflectionText).toBe(CALL_WORDS);
	});

	it("are someone's own: no one else may send them or undo what they kept", async () => {
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		model.reply = JSON.stringify({ items: [CALL] });
		await tell(cardId, CALL_WORDS);
		const other = await asNewUser(2, user.root);

		expect(
			await other.t.mutation(api.followUps.whatHelped.forgetTold, { cardId })
		).toBe("gone");
		expect(
			await other.t.mutation(api.followUps.whatHelped.tell, {
				cardId,
				shareRequested: false,
				text: "mine now",
			})
		).toBe("refused");
		expect(await onScreen()).toContain(CALL.text);
	});
});

describe("Undo on I'll remember that…", () => {
	it("forgets exactly what their words kept: it leaves What Xolace remembers", async () => {
		const walk = await told(WALK);
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		model.reply = JSON.stringify({ items: [CALL] });
		await tell(cardId, CALL_WORDS);
		expect(await onScreen()).toContain(CALL.text);

		expect(
			await user.t.mutation(api.followUps.whatHelped.forgetTold, { cardId })
		).toBe("forgotten");

		const screen = await onScreen();
		expect(screen).not.toContain(CALL.text);
		expect(screen).toContain(WALK.text);
		expect((await helped(cardId, "lighter"))?.kept).toBeUndefined();
		expect(await weightOf(walk)).toBeDefined();
		// Nothing left to forget the second time.
		expect(
			await user.t.mutation(api.followUps.whatHelped.forgetTold, { cardId })
		).toBe("gone");
	});
});

describe("turning memory off", () => {
	it("clears the pick and what their words kept from the check-in", async () => {
		const walk = await told(WALK);
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		await pick(cardId, walk);
		model.reply = JSON.stringify({ items: [CALL] });
		await tell(cardId, CALL_WORDS);
		await user.t.mutation(api.followUps.whatHelped.undoPick, { cardId });
		await pick(cardId, walk);
		expect((await card(cardId))?.helpedPick).toBeDefined();
		expect((await card(cardId))?.helpedPickUndone).toBeDefined();
		expect((await card(cardId))?.helpedNote).toBeDefined();

		await memoryOff();

		// The check-in stays, answered: only what memory added is cleared.
		const after = await card(cardId);
		expect(after).toMatchObject({ _id: cardId, status: "resolved" });
		expect(after?.helpedPick).toBeUndefined();
		expect(after?.helpedPickUndone).toBeUndefined();
		expect(after?.helpedNote).toBeUndefined();
	});
	it("keeps no undone pick when Undo comes after memory is off, before its purge runs", async () => {
		const walk = await told(WALK);
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		await pick(cardId, walk);
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		// Undo lands after the off time, which the purge keeps stamps from.
		vi.setSystemTime(Date.now() + 60_000);

		await user.t.mutation(api.followUps.whatHelped.undoPick, { cardId });
		await settle();

		const after = await card(cardId);
		expect(after?.helpedPick).toBeUndefined();
		expect(after?.helpedPickUndone).toBeUndefined();
	});
});
