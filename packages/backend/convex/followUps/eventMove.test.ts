// @vitest-environment edge-runtime
/**
 * "It got moved" (#1111): on an event-anchored follow-up it moves the event
 * to the day picked. The event gets a new version on that day, resting on
 * them; its event check-ins move with it; the follow-up stays open, still
 * anchored on the event, its version switch and nudge on the new day.
 * Driven through the real path (the follow-up's start, extraction, the
 * rewrite, then the public `moveEvent`), with the model the only stand-in
 * (the workflow's start and cancel are faked); RAG is the in-memory fake.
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
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { EVENT_AFTER_CARD_TEXT } from "./anchors";

const EVENT_CHECK_IN_DEC_22_KEY = /^event_check_in:[^:]+:2026-12-22$/;
const DAY_AFTER_JAN_4_KEY = /^event_check_in:day_after:[^:]+:2027-01-04$/;
const EVENT_MOVE_DAY_OUT_OF_RANGE = /event_move_day_out_of_range/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../jobs/profileStats", () => ({ updateAfterSession: noopJob() }));
vi.mock("../ai/reflectionAgent/trigger", () => ({
	onSessionComplete: noopJob(),
}));
const h = vi.hoisted(() => ({
	captured: [] as { event: string; properties: Record<string, unknown> }[],
}));
vi.mock("../posthog", () => ({
	posthog: {
		capture: (
			_ctx: unknown,
			args: { event: string; properties: Record<string, unknown> }
		) => {
			h.captured.push(args);
			return Promise.resolve();
		},
	},
}));

const CARD_TEXT = "Work was loud on Monday. How is it sitting now?";
const BEFORE =
	"Thursday's interview is getting close. How are you feeling about it?";
const AFTER = "How did Thursday's interview go?";
const MOVED_BEFORE =
	"How are you feeling about your job interview, now it's moved?";
const MOVED_AFTER = "How did your job interview go?";

const model = vi.hoisted(() => ({ items: '{"items":[]}', questionSystem: "" }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (req: { messages: { content: string }[]; system?: unknown }) => {
				const user = req.messages[0].content;
				let text = model.items;
				if (user.startsWith("Write the question")) {
					model.questionSystem = JSON.stringify(req.system);
					text = `Before: ${BEFORE}\nAfter: ${AFTER}`;
				} else if (user.startsWith("Write the check-in")) {
					text = CARD_TEXT;
				}
				return Promise.resolve({
					content: [{ text, type: "text" }],
					id: "msg_1",
					usage: { input_tokens: 900, output_tokens: 40 },
				});
			},
		},
	}),
}));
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
const DAY = 24 * HOUR;

/** Monday 14 December 2026, noon in London (GMT). A standard card expires
 * 18 days on: Friday 1 January 2027, noon. */
const MONDAY = Date.UTC(2026, 11, 14, 12);
/** Wednesday 23 December, 10:00 in London: the morning after Tuesday 22nd. */
const WEDNESDAY_TEN = Date.UTC(2026, 11, 23, 10);

const VENT = "My interview is Thursday and I'm a mess about it.";
const INTERVIEW = {
	event: { date: "2026-12-17", name: "your job interview" },
	importance: "high",
	origin: "stated",
	quote: "My interview is Thursday",
	session: 1,
	text: "They have a job interview on Thursday 17 December.",
	type: "upcoming_event",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(MONDAY);
	store.clear();
	h.captured = [];
	model.items = '{"items":[]}';
	model.questionSystem = "";
	user = await asNewUser();
	await cancelWelcome(user.root);
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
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
			notifications: { ...p.notifications, timezone: "Europe/London" },
		});
	});
});

afterEach(() => {
	vi.useRealTimers();
});

/** Run what is due within the next hours, keeping the test's time. */
async function settle() {
	const now = Date.now();
	await user.root.finishAllScheduledFunctions(() =>
		vi.advanceTimersByTime(MINUTE)
	);
	vi.setSystemTime(now);
}

/** Cancel what the seeded session scheduled for itself (achievements, days out). */
async function cancelPending() {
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

/** A finished session told of the event, read by memory: its anchored card. */
async function anchoredOn(
	event: Record<string, unknown> = INTERVIEW
): Promise<Doc<"follow_up_cards">> {
	model.items = JSON.stringify({ items: [event] });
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
	await settle();
	const card = await cardOf(sessionId);
	expect(card).toMatchObject({ anchorKind: "event", anchorQuestion: BEFORE });
	return card;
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

const move = (card: Doc<"follow_up_cards">, date: string) =>
	user.t.mutation(api.followUps.eventMove.moveEvent, {
		cardId: card._id,
		date,
	});

/** Every version of their upcoming event, oldest first. */
const eventVersions = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect())
			.filter((i) => i.type === "upcoming_event")
			.sort((a, b) => a.version - b.version)
	);

/** The event check-ins planned: for which version, which day, which kind. */
const checkInsPlanned = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("event_check_ins").collect()).map((r) => ({
			date: r.date,
			dueAt: r.dueAt,
			itemId: r.itemId,
			kind: r.kind ?? "day_of",
		}))
	);

/** The card's anchor as a check-in opened with it in hand reads it now. */
const anchorNow = (card: Doc<"follow_up_cards">) =>
	user.t.query(api.followUps.waiting.getAnchor, { cardId: card._id });

/** The check-in as the app reads it now, once they are back. */
const waiting = () => user.t.query(api.followUps.waiting.getWaitingCard, {});

const answersOf = (card: Awaited<ReturnType<typeof waiting>>) =>
	card?.anchor?.answers.map((a) => a.answer);

/** The planned nudges for a card, by when they go. */
const plannedFor = async (card: Doc<"follow_up_cards">) =>
	(
		await user.root.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect()
		)
	)
		.filter(
			(job) =>
				job.state.kind === "pending" &&
				job.name.includes("nudge:sendPlanned") &&
				(job.args[0] as { cardId: string }).cardId === card._id
		)
		.map((job) => ({
			args: job.args[0] as { at: number; cardId: Id<"follow_up_cards"> },
			at: job.scheduledTime,
		}));

/** Run each planned nudge at its time; what the card's nudges then say. */
async function nudgesSent(card: Doc<"follow_up_cards">) {
	const now = Date.now();
	for (const job of await plannedFor(card)) {
		vi.setSystemTime(job.at);
		await user.root.mutation(internal.followUps.nudge.sendPlanned, job.args);
	}
	vi.setSystemTime(now);
	return (
		await user.root.run((ctx) =>
			ctx.db
				.query("outreach")
				.withIndex("by_follow_up", (q) => q.eq("followUpId", card._id))
				.collect()
		)
	).map((n) => ({ at: n.createdAt, body: n.content.body }));
}

/** The event check-ins the sweep queued at `at`, by dedupe key. */
async function sweptAt(at: number): Promise<string[]> {
	vi.setSystemTime(at);
	await user.root.mutation(internal.memory.checkIns.sweep, {});
	return (
		await user.root.run((ctx) =>
			ctx.db
				.query("outreach")
				.withIndex("by_profile_created", (q) =>
					q.eq("emotionalProfileId", user.profileId).gte("createdAt", at)
				)
				.collect()
		)
	).flatMap((o) =>
		o.dedupeKey?.startsWith("event_check_in:") ? [o.dedupeKey] : []
	);
}

describe("It got moved corrects the event (#1111)", () => {
	it("makes a new version on the new day, resting on them, and moves its event check-ins", async () => {
		const card = await anchoredOn();
		const [told] = await eventVersions();
		expect(
			(await checkInsPlanned()).map(({ date, kind }) => ({ date, kind }))
		).toEqual([
			{ date: "2026-12-17", kind: "day_of" },
			{ date: "2026-12-17", kind: "day_after" },
		]);

		expect(await move(card, "2026-12-22")).toMatchObject({
			outcome: "moved",
		});

		const [old, moved] = await eventVersions();
		expect(old).toMatchObject({ _id: told._id, latest: false });
		expect(moved).toMatchObject({
			chainId: told._id,
			event: { date: "2026-12-22", name: "your job interview" },
			latest: true,
			origin: "stated",
			source: { kind: "user" },
			status: "confirmed",
			text: "They have a job interview on Thursday 17 December (moved to Tuesday 22 December).",
			version: 2,
		});
		// Rests on no session, so it carries no quote of one.
		expect(moved.quote).toBeUndefined();
		expect(moved.sessionId).toBeUndefined();
		// The old day's event check-ins went; the new day's, 09:00 London.
		expect(await checkInsPlanned()).toEqual([
			{
				date: "2026-12-22",
				dueAt: Date.UTC(2026, 11, 22, 9),
				itemId: moved._id,
				kind: "day_of",
			},
			{
				date: "2026-12-22",
				dueAt: Date.UTC(2026, 11, 23, 9),
				itemId: moved._id,
				kind: "day_after",
			},
		]);

		// Moved again: the last note gives way to the new one.
		await move(card, "2026-12-29");
		expect((await eventVersions()).at(-1)?.text).toBe(
			"They have a job interview on Thursday 17 December (moved to Tuesday 29 December)."
		);
	});

	it("sends the new day's event check-in, nothing on the old day, and no day-after push beside the follow-up's", async () => {
		const card = await anchoredOn();
		await move(card, "2026-12-22");

		// Thursday 17th, the old day: nothing.
		expect(await sweptAt(Date.UTC(2026, 11, 17, 9))).toEqual([]);
		expect(await sweptAt(Date.UTC(2026, 11, 18, 9))).toEqual([]);
		// Tuesday 22nd: today's the day.
		const [day] = await sweptAt(Date.UTC(2026, 11, 22, 9));
		expect(day).toMatch(EVENT_CHECK_IN_DEC_22_KEY);
		// Wednesday 23rd at 09:00: the follow-up asks at 10:00, so not this.
		expect(await sweptAt(Date.UTC(2026, 11, 23, 9))).toEqual([]);
	});
});

describe("the follow-up after It got moved (#1111)", () => {
	it("stays open and anchored on the moved event, asking without naming a day, and switches version after the new day", async () => {
		const card = await anchoredOn();
		vi.setSystemTime(MONDAY + DAY);
		await user.t.mutation(api.followUps.markReturn, {});
		expect(answersOf(await waiting())).toEqual([
			"steady_enough",
			"nervous",
			"dreading_it",
			"moved",
		]);

		const result = await move(card, "2026-12-22");
		const [, moved] = await eventVersions();
		expect(await cardOf(card.sessionId)).toMatchObject({
			anchorDate: "2026-12-22",
			anchorItemId: moved._id,
			anchorKind: "event",
			anchorQuestion: MOVED_BEFORE,
			anchorQuestionAfter: MOVED_AFTER,
			status: "ready",
		});
		expect((await cardOf(card.sessionId)).userResponse).toBeUndefined();
		// What the check-in asks now comes back with the move.
		expect(result).toMatchObject({
			anchor: { date: "2026-12-22", kind: "event", question: MOVED_BEFORE },
			outcome: "moved",
		});

		// Friday 18th: the old day is over, the new one still ahead.
		vi.setSystemTime(Date.UTC(2026, 11, 18, 12));
		expect(await anchorNow(card)).toMatchObject({
			date: "2026-12-22",
			kind: "event",
			question: MOVED_BEFORE,
		});
		// Tuesday 22nd itself is still before it.
		vi.setSystemTime(Date.UTC(2026, 11, 22, 20));
		expect((await anchorNow(card))?.question).toBe(MOVED_BEFORE);
		// Wednesday 23rd: how it went, with It got moved still on offer.
		vi.setSystemTime(Date.UTC(2026, 11, 23, 8));
		const after = await anchorNow(card);
		expect(after?.question).toBe(MOVED_AFTER);
		expect(after?.answers.map((a) => a.answer)).toEqual([
			"went_well",
			"mixed",
			"was_hard",
			"moved",
		]);

		// It got moved resolves nothing: an answer still can.
		await user.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "went_well",
			cardId: card._id,
			response: "lighter",
		});
		expect(await cardOf(card.sessionId)).toMatchObject({
			anchorAnswer: "went_well",
			status: "resolved",
		});
	});

	it("nudges the morning after the new day, asking how it went, and drops the old day's plan", async () => {
		const card = await anchoredOn();
		await move(card, "2026-12-22");

		expect((await cardOf(card.sessionId)).nudgeAt).toBe(WEDNESDAY_TEN);
		expect(await nudgesSent(card)).toEqual([
			{ at: WEDNESDAY_TEN, body: EVENT_AFTER_CARD_TEXT },
		]);
	});

	it("past the follow-up's expiry sends no nudge, and the day-after event check-in asks instead", async () => {
		const card = await anchoredOn();
		// Monday 4 January: its morning is after the card's expiry (1 January).
		await move(card, "2027-01-04");

		expect(await nudgesSent(card)).toEqual([]);
		// Until then the check-in asks about it ahead.
		vi.setSystemTime(Date.UTC(2026, 11, 31, 12));
		await user.t.mutation(api.followUps.markReturn, {});
		expect((await waiting())?.anchor?.question).toBe(MOVED_BEFORE);
		// A card no longer pending holds back no push: both go.
		expect(await sweptAt(Date.UTC(2027, 0, 4, 9))).toHaveLength(1);
		const [dayAfter] = await sweptAt(Date.UTC(2027, 0, 5, 9));
		expect(dayAfter).toMatch(DAY_AFTER_JAN_4_KEY);
	});

	it("says it moved in analytics, without the event or its day", async () => {
		const card = await anchoredOn();
		await move(card, "2026-12-22");
		await move(card, "2027-01-04");

		const moved = h.captured.filter((c) => c.event === "check_in_event_moved");
		expect(moved.map((c) => c.properties)).toEqual([
			{
				days_moved: 5,
				escalation_derived: false,
				nudge_planned: true,
				plan: "free",
				tier: "standard",
				version: "before",
			},
			{
				days_moved: 13,
				escalation_derived: false,
				nudge_planned: false,
				plan: "free",
				tier: "standard",
				version: "before",
			},
		]);
	});
});

describe("what It got moved won't move (#1111)", () => {
	it("is no answer the event's questions are written for", async () => {
		await anchoredOn();
		expect(model.questionSystem).toContain("Dreading it");
		expect(model.questionSystem).toContain("It was hard");
		expect(model.questionSystem).not.toContain("It got moved");
	});

	it("moves nothing once the event is forgotten", async () => {
		const card = await anchoredOn();
		const [told] = await eventVersions();
		await user.t.mutation(api.memory.remember.forget, { itemId: told._id });

		expect(await move(card, "2026-12-22")).toEqual({ outcome: "gone" });
		expect(await eventVersions()).toHaveLength(1);
		expect((await cardOf(card.sessionId)).anchorDate).toBe("2026-12-17");
	});

	it("offers no move for an event that comes round every year", async () => {
		const card = await anchoredOn({
			...INTERVIEW,
			event: { date: "2026-12-17", yearly: true },
			text: "Their mum's birthday is on 17 December.",
		});
		vi.setSystemTime(MONDAY + DAY);
		await user.t.mutation(api.followUps.markReturn, {});
		expect(answersOf(await waiting())).toEqual([
			"steady_enough",
			"nervous",
			"dreading_it",
		]);
		expect(await move(card, "2026-12-22")).toEqual({ outcome: "gone" });
	});

	it("keeps nothing on their Never learn list", async () => {
		const card = await anchoredOn();
		await user.root.run((ctx) =>
			ctx.db.insert("memory_do_not_record", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				text: "job interview",
			})
		);

		expect(await move(card, "2026-12-22")).toEqual({ outcome: "refused" });
		expect(await eventVersions()).toHaveLength(1);
		expect((await cardOf(card.sessionId)).anchorQuestion).toBe(BEFORE);
	});

	it("changes nothing for the day it is already on", async () => {
		const card = await anchoredOn();
		expect(await move(card, "2026-12-17")).toEqual({ outcome: "unchanged" });
		expect(await eventVersions()).toHaveLength(1);
	});

	it("refuses a day before yesterday or past a year ahead", async () => {
		const card = await anchoredOn();
		await expect(move(card, "2026-12-12")).rejects.toThrow(
			EVENT_MOVE_DAY_OUT_OF_RANGE
		);
		await expect(move(card, "2027-12-16")).rejects.toThrow(
			EVENT_MOVE_DAY_OUT_OF_RANGE
		);
		await expect(move(card, "Thursday")).rejects.toThrow(
			EVENT_MOVE_DAY_OUT_OF_RANGE
		);
		expect(await eventVersions()).toHaveLength(1);
	});
});
