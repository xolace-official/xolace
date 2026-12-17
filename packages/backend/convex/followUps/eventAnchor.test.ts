// @vitest-environment edge-runtime
/**
 * A follow-up anchored on an upcoming event (#1107): told in its session and
 * dated before its second nudge, the event is asked about ahead of a tool,
 * before it through its day and after it once that day is over where they
 * are. An answer after it marks the event as asked, and the mirror, Talk and
 * Telegram carry how it went instead of asking. Driven through the real
 * path: the follow-up's start, extraction, the rewrite, the check-in's read,
 * the answer and a reader's turn (the nudge: `eventNudge.test.ts`). The model is the only stand-in
 * (the workflow's start and cancel are faked, as its sleeps aren't under
 * test); RAG is the in-memory fake.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	cancelWelcome,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	noopJob,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { type AnchorAnswer, EVENT_AFTER_CARD_TEXT } from "./anchors";

const INTERVIEW_WORD = /interview/i;
const NEVER_ASK_HOW_IT_WENT_AGAIN = /never ask how it went again/;
const ASK_HOW_IT_WENT_NEAR_THE_START = /ask how it went near the start/;
const ASK_HOW_IT_WENT_NEAR_THE_START_OF_YOUR_REPLY =
	/ask how it went near the start of your reply/;
const CHECKED_IN = /checked in/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../jobs/profileStats", () => ({ updateAfterSession: noopJob() }));
vi.mock("../ai/reflectionAgent/trigger", () => ({
	onSessionComplete: noopJob(),
}));

const CARD_TEXT = "Work was loud on Monday. How is it sitting now?";
const BEFORE =
	"Thursday's interview is getting close. How are you feeling about it?";
const AFTER = "How did the interview go?";
const TOOL_QUESTION = "The walk helped last time. Did it help now?";

/**
 * The model: extraction gets `items`, the card writer `CARD_TEXT`, the
 * anchor's writer the event's two questions, or the tool's one.
 */
const model = vi.hoisted(() => ({
	/** The event writer's reply in place of its two questions, when set. */
	eventReply: null as string | null,
	items: '{"items":[]}',
	prompts: [] as { system: string; user: string }[],
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (req: { messages: { content: string }[]; system: string }) => {
				const prompt = { system: req.system, user: req.messages[0].content };
				model.prompts.push(prompt);
				let text = model.items;
				if (prompt.user.startsWith("Write the question")) {
					text = prompt.system.includes("Before:")
						? (model.eventReply ?? `Before: ${BEFORE}\nAfter: ${AFTER}`)
						: TOOL_QUESTION;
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
const HOUR = 60 * MINUTE;

/** Monday 14 December 2026, noon in London. A standard card's second nudge
 * goes four days on: Friday 18 December, noon. */
const MONDAY = Date.UTC(2026, 11, 14, 12);
/** Thursday 17 December, the interview's day: eight in the evening, UTC. */
const THURSDAY_EVENING = Date.UTC(2026, 11, 17, 20);
/** 03:00 UTC on Friday: still Thursday evening in Los Angeles. */
const LA_THURSDAY_EVENING = Date.UTC(2026, 11, 18, 3);
/** Just past midnight on Friday in Los Angeles. */
const LA_JUST_PAST_MIDNIGHT = Date.UTC(2026, 11, 18, 8, 30);
/** Just past midnight on Friday 18 December in London. */
const FRIDAY_LONDON = Date.UTC(2026, 11, 18, 0, 30);

const VENT =
	"My interview is Thursday and I'm a mess. A walk round the block helped calm me down.";
const INTERVIEW = {
	event: { date: "2026-12-17" },
	importance: "high",
	origin: "stated",
	quote: "My interview is Thursday",
	session: 1,
	text: "They have a job interview on Thursday 17 December.",
	type: "upcoming_event",
};
const WALK_TOOL = {
	importance: "medium",
	origin: "stated",
	quote: "A walk round the block helped calm me down",
	session: 1,
	text: "A walk round the block helps them.",
	tool: {
		how_to_tell: "They come back calmer.",
		steps: ["Step outside", "Walk once round the block"],
		when_to_use: "When they feel wound up.",
	},
	type: "tool",
};

const BEFORE_ANSWERS = [
	{ answer: "steady_enough", label: "Steady enough", response: "lighter" },
	{ answer: "nervous", label: "Nervous", response: "still_here" },
	{ answer: "dreading_it", label: "Dreading it", response: "heavier" },
	// Not an answer: it opens the day picker (#1111).
	{ answer: "moved", label: "It got moved" },
];
const AFTER_ANSWERS = [
	{ answer: "went_well", label: "It went well", response: "lighter" },
	{ answer: "mixed", label: "Mixed", response: "still_here" },
	{ answer: "was_hard", label: "It was hard", response: "heavier" },
	{ answer: "moved", label: "It got moved" },
];

const reply = (...items: Record<string, unknown>[]) => {
	model.items = JSON.stringify({ items });
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(MONDAY);
	store.clear();
	model.eventReply = null;
	model.items = '{"items":[]}';
	model.prompts = [];
	user = await asNewUser();
	await cancelWelcome(user.root);
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
	await setTimezone("Europe/London");
});

afterEach(() => {
	vi.useRealTimers();
});

async function setTimezone(timezone: string) {
	await user.root.run(async (ctx) => {
		const p = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!p) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", p._id, {
			notifications: { ...p.notifications, timezone },
		});
	});
}

/**
 * A finished session that earned a follow-up, told what the model replies,
 * and memory's read of it, which queues the rewrite. Returns its card.
 */
async function toldAndRewritten(
	...items: Record<string, unknown>[]
): Promise<Doc<"follow_up_cards">> {
	reply(...items);
	const sessionId = await seedSession(user.root, user.profileId, {
		confirmationState: "confirmed",
		createdAt: Date.now(),
		mirrorText: "That sounds like a lot to carry.",
		rawInput: VENT,
		requiresFollowUp: true,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, { intensity: 6 });
	await user.root.action(internal.followUps.startFollowUpWorkflow, {
		sessionId,
	});
	await cancelPending();
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await drain();
	return cardOf(sessionId);
}

/** Run what is scheduled, keeping the test's time. */
async function drain() {
	const now = Date.now();
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	vi.setSystemTime(now);
}

/**
 * Cancel what the seeded session scheduled for itself (achievements, days
 * out): draining would run it and move the clock past the event.
 */
async function cancelPending() {
	// Clearing the timers resets the fake clock: keep the test's time.
	const now = Date.now();
	vi.clearAllTimers();
	vi.setSystemTime(now);
	await user.root.run(async (ctx) => {
		for (const job of await ctx.db.system
			.query("_scheduled_functions")
			.collect()) {
			if (job.state.kind === "pending") {
				await ctx.scheduler.cancel(job._id);
			}
		}
	});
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

const fresh = async (card: Doc<"follow_up_cards">) => cardOf(card.sessionId);

const eventItem = async () => {
	const items = await user.root.run((ctx) =>
		ctx.db.query("memory_items").collect()
	);
	const event = items.find((i) => i.type === "upcoming_event" && i.latest);
	if (!event) {
		throw new Error("no upcoming event kept");
	}
	return event;
};

/** The person comes back at `at`, and the check-in waits for them. */
async function backAt(at: number) {
	vi.setSystemTime(at);
	await user.t.mutation(api.followUps.markReturn, {});
}

const waiting = () => user.t.query(api.followUps.waiting.getWaitingCard, {});

/** Answer in the app at `at`, as a build sends it, and let what it scheduled run. */
async function answerAt(
	at: number,
	cardId: Id<"follow_up_cards">,
	response: "lighter" | "still_here" | "heavier",
	anchorAnswer: AnchorAnswer
) {
	vi.setSystemTime(at);
	await user.t.mutation(api.followUps.resolveCard, {
		anchorAnswer,
		cardId,
		response,
	});
	await drain();
}

/** What a reader carries for a turn now. */
const turn = async (reader: "mirror" | "talk" | "telegram") =>
	(
		await user.root.query(internal.memory.gate.readForTurn, {
			profileId: user.profileId,
			reader,
		})
	).profile ?? "";

describe("the event rung (#1107)", () => {
	it("anchors a follow-up on an event dated before its second nudge, ahead of a tool", async () => {
		const card = await toldAndRewritten(INTERVIEW, WALK_TOOL);

		expect(card).toMatchObject({
			anchorDate: "2026-12-17",
			anchorItemId: (await eventItem())._id,
			anchorKind: "event",
			anchorQuestion: BEFORE,
			anchorQuestionAfter: AFTER,
			// Old builds, the nudge and the widget still read a feeling question.
			cardText: CARD_TEXT,
			status: "pending",
		});
		const [asked] = model.prompts.filter((p) =>
			p.user.startsWith("Write the question")
		);
		expect(asked?.user).toContain("job interview");
		expect(asked?.user).toContain("Thursday 17 December");
	});

	it("leaves an event dated after the second nudge to a later check-in: the tool is asked about", async () => {
		const card = await toldAndRewritten(
			{ ...INTERVIEW, event: { date: "2026-12-19" } },
			WALK_TOOL
		);

		expect(card).toMatchObject({
			anchorKind: "tool",
			anchorQuestion: TOOL_QUESTION,
		});
		expect(card.anchorDate).toBeUndefined();
	});

	it("anchors on an event dated the second nudge's own day: its day starts before the nudge", async () => {
		const card = await toldAndRewritten(
			{ ...INTERVIEW, event: { date: "2026-12-18" } },
			WALK_TOOL
		);

		expect(card).toMatchObject({
			anchorDate: "2026-12-18",
			anchorKind: "event",
		});
	});

	it("reads the window in their own time zone", async () => {
		// Saturday 19 December starts at 11:00 UTC on Friday in Auckland, an
		// hour before the second nudge; in London it starts after it.
		await setTimezone("Pacific/Auckland");
		const card = await toldAndRewritten(
			{ ...INTERVIEW, event: { date: "2026-12-19" } },
			WALK_TOOL
		);

		expect(card).toMatchObject({
			anchorDate: "2026-12-19",
			anchorKind: "event",
		});
	});

	it("keeps the card as it was when the writer leaves a question empty", async () => {
		// An empty "Before:" must not take the After line as its question.
		model.eventReply = `Before:\nAfter: ${AFTER}`;
		const card = await toldAndRewritten(INTERVIEW);

		expect(
			model.prompts.some((p) => p.user.startsWith("Write the question"))
		).toBe(true);
		expect(card).toMatchObject({ cardText: CARD_TEXT, status: "pending" });
		expect(card.anchorKind).toBeUndefined();
		expect(card.anchorQuestion).toBeUndefined();
		expect(card.anchorDate).toBeUndefined();
	});

	it("never anchors on an event Xolace only guessed", async () => {
		const card = await toldAndRewritten({ ...INTERVIEW, origin: "inferred" });

		expect(card.anchorKind).toBeUndefined();
	});
});

describe("before and after (#1107)", () => {
	it("asks ahead of it through its day, and how it went once the day is over", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await backAt(THURSDAY_EVENING);

		expect(await waiting()).toMatchObject({
			anchor: { answers: BEFORE_ANSWERS, kind: "event", question: BEFORE },
			cardText: CARD_TEXT,
		});
		expect(
			await user.t.query(api.followUps.waiting.getAnchor, { cardId: card._id })
		).toMatchObject({ answers: BEFORE_ANSWERS, question: BEFORE });

		vi.setSystemTime(FRIDAY_LONDON);
		const after = await waiting();
		expect(after).toMatchObject({
			anchor: { answers: AFTER_ANSWERS, kind: "event", question: AFTER },
		});
		// Still a feeling question for old builds, never naming the event.
		expect(after?.cardText).toBe(EVENT_AFTER_CARD_TEXT);
		expect(after?.cardText).not.toMatch(INTERVIEW_WORD);
		expect(
			await user.t.query(api.followUps.waiting.getAnchor, { cardId: card._id })
		).toMatchObject({ answers: AFTER_ANSWERS, question: AFTER });
		// A build from before `now` passed its local day, unused.
		const day = "2026-12-18";
		expect(
			await user.t.query(api.followUps.waiting.getWaitingCard, { day })
		).toMatchObject({ anchor: { question: AFTER } });
		expect(
			await user.t.query(api.followUps.waiting.getAnchor, {
				cardId: card._id,
				day,
			})
		).toMatchObject({ question: AFTER });
	});

	it("turns over at the client's now crossing their midnight, not at the clock", async () => {
		// A query can't read the clock: Convex reruns it only when its rows
		// change, so the version must come from the `now` the client moves.
		const card = await toldAndRewritten(INTERVIEW);
		await backAt(THURSDAY_EVENING);
		const asked = async (now: number) => ({
			anchor: (
				await user.t.query(api.followUps.waiting.getAnchor, {
					cardId: card._id,
					now,
				})
			)?.question,
			waiting: (
				await user.t.query(api.followUps.waiting.getWaitingCard, { now })
			)?.anchor?.question,
		});

		// The clock stays on Thursday evening; only the client's now moves.
		expect(await asked(THURSDAY_EVENING)).toEqual({
			anchor: BEFORE,
			waiting: BEFORE,
		});
		expect(await asked(FRIDAY_LONDON)).toEqual({
			anchor: AFTER,
			waiting: AFTER,
		});

		// And past midnight on the clock, a client still on Thursday reads Thursday's.
		vi.setSystemTime(FRIDAY_LONDON);
		expect(await asked(THURSDAY_EVENING)).toEqual({
			anchor: BEFORE,
			waiting: BEFORE,
		});
	});

	it("switches at the end of the day in their own time zone", async () => {
		await setTimezone("America/Los_Angeles");
		await toldAndRewritten(INTERVIEW);
		// 03:00 UTC Friday is still Thursday evening in Los Angeles.
		await backAt(LA_THURSDAY_EVENING);
		expect((await waiting())?.anchor?.question).toBe(BEFORE);

		vi.setSystemTime(LA_JUST_PAST_MIDNIGHT);
		expect((await waiting())?.anchor?.question).toBe(AFTER);
	});
});

describe("once the event may not be asked about (#1107)", () => {
	it("asks the mirror as written once they forget it, even after its day, and marks nothing", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await user.t.mutation(api.memory.remember.forget, {
			itemId: (await eventItem())._id,
		});
		await backAt(FRIDAY_LONDON);

		expect(await waiting()).toMatchObject({
			anchor: { kind: "mirror", question: CARD_TEXT },
			cardText: CARD_TEXT,
		});
		expect(
			await user.t.query(api.followUps.waiting.getAnchor, { cardId: card._id })
		).toMatchObject({ kind: "mirror", question: CARD_TEXT });

		await answerAt(FRIDAY_LONDON + HOUR, card._id, "lighter", "went_well");
		const resolved = await fresh(card);
		expect(resolved).toMatchObject({
			status: "resolved",
			userResponse: "lighter",
		});
		expect(resolved.anchorAnswer).toBeUndefined();
		const items = await user.root.run((ctx) =>
			ctx.db.query("memory_items").collect()
		);
		expect(items.every((i) => i.askedAfter === undefined)).toBe(true);
	});

	it("clears its day and both questions when memory goes off", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await drain();

		const cleared = await fresh(card);
		expect(cleared.cardText).toBe(CARD_TEXT);
		for (const field of [
			"anchorDate",
			"anchorItemId",
			"anchorKind",
			"anchorQuestion",
			"anchorQuestionAfter",
			"nudgeAt",
		] as const) {
			expect(cleared[field]).toBeUndefined();
		}
	});
});

describe("the asked mark (#1107)", () => {
	it("an answer after the event marks it asked, and the mirror, Talk and Telegram carry it instead of asking", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await answerAt(FRIDAY_LONDON + 11 * HOUR, card._id, "lighter", "went_well");

		expect(await fresh(card)).toMatchObject({
			anchorAnswer: "went_well",
			status: "resolved",
			userResponse: "lighter",
		});
		expect((await eventItem()).askedAfter).toMatchObject({
			answer: "went_well",
			cardId: card._id,
			date: "2026-12-17",
		});
		for (const reader of ["mirror", "talk", "telegram"] as const) {
			const carried = await turn(reader);
			expect(carried).toContain(
				"job interview on Thursday 17 December. (yesterday; after it, they checked in: it went well)"
			);
			expect(carried).toMatch(NEVER_ASK_HOW_IT_WENT_AGAIN);
			expect(carried).not.toMatch(ASK_HOW_IT_WENT_NEAR_THE_START);
		}
	});

	it("a before-answer marks nothing: once it has passed they are still asked how it went", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await answerAt(THURSDAY_EVENING, card._id, "still_here", "nervous");

		expect(await fresh(card)).toMatchObject({
			anchorAnswer: "nervous",
			userResponse: "still_here",
		});
		expect((await eventItem()).askedAfter).toBeUndefined();
		vi.setSystemTime(FRIDAY_LONDON + 11 * HOUR);
		for (const reader of ["mirror", "talk", "telegram"] as const) {
			const carried = await turn(reader);
			expect(carried).toMatch(ASK_HOW_IT_WENT_NEAR_THE_START_OF_YOUR_REPLY);
			expect(carried).not.toMatch(CHECKED_IN);
		}
	});

	it("an after-answer sent while the day is not over marks nothing: it can't say how it went", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await answerAt(THURSDAY_EVENING, card._id, "lighter", "went_well");

		expect(await fresh(card)).toMatchObject({
			anchorAnswer: "went_well",
			status: "resolved",
		});
		expect((await eventItem()).askedAfter).toBeUndefined();
	});

	it("marks it by the version answered, even if their time zone moves before the mark runs", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		// Answered just past midnight in London, then a move to Los Angeles,
		// where Thursday is not over yet, before the scheduled mark runs.
		vi.setSystemTime(FRIDAY_LONDON);
		await user.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "went_well",
			cardId: card._id,
			response: "lighter",
		});
		await setTimezone("America/Los_Angeles");
		await drain();

		expect((await eventItem()).askedAfter).toMatchObject({
			answer: "went_well",
			cardId: card._id,
			date: "2026-12-17",
		});
	});

	it("a mark scheduled with its card alone reads the version at its answer", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", card._id, {
				anchorAnswer: "went_well",
				resolvedAt: THURSDAY_EVENING,
				status: "resolved",
				userResponse: "lighter",
			})
		);
		vi.setSystemTime(FRIDAY_LONDON);
		await user.root.mutation(internal.memory.eventAsked.markAsked, {
			cardId: card._id,
		});
		expect((await eventItem()).askedAfter).toBeUndefined();

		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", card._id, { resolvedAt: FRIDAY_LONDON })
		);
		await user.root.mutation(internal.memory.eventAsked.markAsked, {
			cardId: card._id,
		});
		expect((await eventItem()).askedAfter).toMatchObject({
			answer: "went_well",
		});
	});

	it("takes a before-answer sent once the day is over, from a check-in opened on it", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await answerAt(FRIDAY_LONDON, card._id, "heavier", "dreading_it");

		expect(await fresh(card)).toMatchObject({
			anchorAnswer: "dreading_it",
			userResponse: "heavier",
		});
		expect((await eventItem()).askedAfter).toBeUndefined();
	});
});
