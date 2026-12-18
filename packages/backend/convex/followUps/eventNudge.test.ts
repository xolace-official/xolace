// @vitest-environment edge-runtime
/**
 * An event-anchored follow-up's nudge (#1110): once the rewrite anchors it
 * on an event, it nudges once, at 10:00 the morning after the event where
 * they are, past their quiet window, in place of the workflow's cadence, and
 * not at all past the card's expiry. It asks the after version, and the
 * day-after event check-in stands down for it. Driven through the real path:
 * the follow-up's start, extraction, the rewrite, the scheduled nudge, the
 * cadence's nudge and the event check-in sweep. The model is the only
 * stand-in (the workflow's start and cancel are faked: its sleeps aren't
 * under test, its nudge is called as it would be); RAG is the in-memory fake.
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
import { EVENT_AFTER_CARD_TEXT } from "./anchors";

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
const model = vi.hoisted(() => ({ items: '{"items":[]}' }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (req: { messages: { content: string }[]; system: string }) => {
				const user = req.messages[0].content;
				let text = model.items;
				if (user.startsWith("Write the question")) {
					text = req.system.includes("Before:")
						? `Before: ${BEFORE}\nAfter: ${AFTER}`
						: TOOL_QUESTION;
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

/** Monday 14 December 2026, noon in London (GMT, UTC+0). A standard card
 * expires 18 days on: Friday 1 January 2027, noon. */
const MONDAY = Date.UTC(2026, 11, 14, 12);
/** Friday 18 December, 10:00 in London: the morning after Thursday's event. */
const FRIDAY_TEN_LONDON = Date.UTC(2026, 11, 18, 10);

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

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(MONDAY);
	store.clear();
	model.items = '{"items":[]}';
	user = await asNewUser();
	await cancelWelcome(user.root);
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
	await notify({ timezone: "Europe/London" });
});

afterEach(() => {
	vi.useRealTimers();
});

/** Set their notification settings: time zone, quiet window. */
async function notify(
	set: Partial<Doc<"preferences">["notifications"]>
): Promise<void> {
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
			notifications: { ...p.notifications, ...set },
		});
	});
}

/**
 * Run what is due within the next hours (extraction, the rewrite), keeping
 * the test's time: a nudge planned days on stays planned.
 */
async function settle() {
	const now = Date.now();
	await user.root.finishAllScheduledFunctions(() =>
		vi.advanceTimersByTime(MINUTE)
	);
	vi.setSystemTime(now);
}

/** The nudges planned for a card: when each goes, and what it is called with. */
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
			id: job._id,
		}));

/** Run each nudge planned for the card, at the time it was planned for. */
async function runPlanned(card: Doc<"follow_up_cards">) {
	const now = Date.now();
	for (const job of await plannedFor(card)) {
		await user.root.run((ctx) => ctx.scheduler.cancel(job.id));
		vi.setSystemTime(job.at);
		await user.root.mutation(internal.followUps.nudge.sendPlanned, job.args);
	}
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

/**
 * A finished session that earned a follow-up, told what the model replies,
 * and memory's read of it, which queues the rewrite. Returns its card.
 */
async function toldAndRewritten(
	...items: Record<string, unknown>[]
): Promise<Doc<"follow_up_cards">> {
	model.items = JSON.stringify({ items });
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
	return cardOf(sessionId);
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

/** The card's nudges, oldest first: when each was queued and what it says. */
const nudgesOf = async (card: Doc<"follow_up_cards">) =>
	(
		await user.root.run((ctx) =>
			ctx.db
				.query("outreach")
				.withIndex("by_follow_up", (q) => q.eq("followUpId", card._id))
				.collect()
		)
	).map((n) => ({ at: n.createdAt, body: n.content.body }));

/** The workflow's cadence nudge, as it calls it at `at`. */
async function cadenceNudgeAt(card: Doc<"follow_up_cards">, at: number) {
	vi.setSystemTime(at);
	await user.root.mutation(internal.followUps.sendFollowUpNudge, {
		workflowId: card.workflowId,
	});
}

/** The day-after event check-ins queued for them. */
const dayAfterCheckIns = async () =>
	(
		await user.root.run((ctx) =>
			ctx.db
				.query("outreach")
				.withIndex("by_profile_created", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect()
		)
	).filter((o) => o.dedupeKey?.startsWith("event_check_in:day_after:"));

/** The event check-in sweep, as its cron runs it at `at`. */
async function sweepAt(at: number) {
	vi.setSystemTime(at);
	await user.root.mutation(internal.memory.checkIns.sweep, {});
}

describe("the morning-after nudge (#1110)", () => {
	it("goes once at 10:00 the morning after the event, in place of the cadence, asking how it went", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		expect(card).toMatchObject({
			anchorDate: "2026-12-17",
			anchorKind: "event",
			nudgeAt: FRIDAY_TEN_LONDON,
		});
		expect((await plannedFor(card)).map((j) => j.at)).toEqual([
			FRIDAY_TEN_LONDON,
		]);

		// The workflow's stage 1 (Tuesday) and stage 2 (Friday noon) nudges.
		await cadenceNudgeAt(card, MONDAY + DAY);
		await cadenceNudgeAt(card, MONDAY + 4 * DAY);
		expect(await nudgesOf(card)).toEqual([]);

		await runPlanned(card);
		expect(await nudgesOf(card)).toEqual([
			{ at: FRIDAY_TEN_LONDON, body: EVENT_AFTER_CARD_TEXT },
		]);
	});

	it.each([
		// 10:00 Friday in Los Angeles (UTC-8) is 18:00 UTC.
		["America/Los_Angeles", Date.UTC(2026, 11, 18, 18)],
		// 10:00 Friday in Auckland (UTC+13) is still Thursday, 21:00 UTC.
		["Pacific/Auckland", Date.UTC(2026, 11, 17, 21)],
	])(
		"goes at 10:00 their time in %s, the after version there",
		async (timezone, at) => {
			await notify({ timezone });
			const card = await toldAndRewritten(INTERVIEW);
			expect(card.nudgeAt).toBe(at);

			await runPlanned(card);
			expect(await nudgesOf(card)).toEqual([
				{ at, body: EVENT_AFTER_CARD_TEXT },
			]);
		}
	);

	it("goes when their quiet window ends, when 10:00 falls inside it", async () => {
		await notify({ quietWindow: { dontReachAfter: 21, dontReachBefore: 12 } });
		const card = await toldAndRewritten(INTERVIEW);
		const noon = Date.UTC(2026, 11, 18, 12);
		expect(card.nudgeAt).toBe(noon);

		await runPlanned(card);
		expect(await nudgesOf(card)).toEqual([
			{ at: noon, body: EVENT_AFTER_CARD_TEXT },
		]);
	});

	it("follows the event's day when it moves, and sends nothing once that falls after the card's expiry", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		const moveTo = async (date: string) => {
			expect(
				await user.t.mutation(api.followUps.eventMove.moveEvent, {
					cardId: card._id,
					date,
				})
			).toMatchObject({ outcome: "moved" });
		};

		// Moved to Tuesday 22nd: the 23rd's morning, and Friday's plan stands down.
		await moveTo("2026-12-22");
		const wednesday = Date.UTC(2026, 11, 23, 10);
		expect((await cardOf(card.sessionId)).nudgeAt).toBe(wednesday);
		// Moved again, to Monday 4 January: its morning is past the card's
		// expiry (1 January, noon), so no nudge goes, the cadence's neither.
		await moveTo("2027-01-04");
		expect((await cardOf(card.sessionId)).nudgeAt).toBe(
			Date.UTC(2027, 0, 5, 10)
		);
		expect((await plannedFor(card)).map((j) => j.at)).toEqual([
			FRIDAY_TEN_LONDON,
			wednesday,
		]);

		await runPlanned(card);
		await cadenceNudgeAt(card, MONDAY + 4 * DAY);
		expect(await nudgesOf(card)).toEqual([]);
	});

	it("moves with them when their time zone or quiet window changes", async () => {
		await notify({ timezone: "Pacific/Auckland" });
		const card = await toldAndRewritten(INTERVIEW);
		// 10:00 Friday in Auckland (UTC+13) is Thursday, 21:00 UTC.
		const auckland = Date.UTC(2026, 11, 17, 21);
		expect(card.nudgeAt).toBe(auckland);

		// They move to Los Angeles: 10:00 Friday there is 18:00 UTC.
		await user.t.mutation(api.preferences.update, {
			notificationTimezone: "America/Los_Angeles",
		});
		const losAngeles = Date.UTC(2026, 11, 18, 18);
		expect((await cardOf(card.sessionId)).nudgeAt).toBe(losAngeles);

		// A reach change moves nothing.
		await user.t.mutation(api.preferences.update, {
			notificationReach: "quiet",
		});
		expect((await cardOf(card.sessionId)).nudgeAt).toBe(losAngeles);

		// Quiet until 11:00 there: the nudge waits for it.
		await user.t.mutation(api.preferences.update, {
			notificationQuietWindow: { dontReachAfter: 22, dontReachBefore: 11 },
		});
		const eleven = Date.UTC(2026, 11, 18, 19);
		expect((await cardOf(card.sessionId)).nudgeAt).toBe(eleven);
		expect((await plannedFor(card)).map((j) => j.at)).toEqual([
			auckland,
			losAngeles,
			eleven,
		]);

		// Only the plan standing sends.
		await runPlanned(card);
		expect(await nudgesOf(card)).toEqual([
			{ at: eleven, body: EVENT_AFTER_CARD_TEXT },
		]);
	});

	it("nudges once when their time zone goes there and back before it is due", async () => {
		await notify({ timezone: "Pacific/Auckland" });
		const card = await toldAndRewritten(INTERVIEW);
		const auckland = Date.UTC(2026, 11, 17, 21);
		expect(card.nudgeAt).toBe(auckland);

		for (const timezone of ["America/Los_Angeles", "Pacific/Auckland"]) {
			await user.t.mutation(api.preferences.update, {
				notificationTimezone: timezone,
			});
		}
		expect((await cardOf(card.sessionId)).nudgeAt).toBe(auckland);
		// Auckland's time is planned twice, and both are still the plan.
		expect((await plannedFor(card)).map((j) => j.at)).toEqual([
			auckland,
			Date.UTC(2026, 11, 18, 18),
			auckland,
		]);

		await runPlanned(card);
		expect(await nudgesOf(card)).toEqual([
			{ at: auckland, body: EVENT_AFTER_CARD_TEXT },
		]);
	});

	it("asks the mirror as written once they forget the event", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		const event = await user.root.run(async (ctx) =>
			(await ctx.db.query("memory_items").collect()).find(
				(i) => i.type === "upcoming_event"
			)
		);
		if (!event) {
			throw new Error("no upcoming event kept");
		}
		await user.t.mutation(api.memory.remember.forget, { itemId: event._id });

		await runPlanned(card);
		expect((await nudgesOf(card)).map((n) => n.body)).toEqual([CARD_TEXT]);
	});

	it("never goes once they are back: the card waits for them in the app", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		vi.setSystemTime(MONDAY + DAY);
		await user.t.mutation(api.followUps.markReturn, {});

		await runPlanned(card);
		expect(await nudgesOf(card)).toEqual([]);
	});

	it("gives the card back to its cadence when memory goes off", async () => {
		const card = await toldAndRewritten(INTERVIEW);
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await settle();
		expect((await cardOf(card.sessionId)).nudgeAt).toBeUndefined();

		await cadenceNudgeAt(card, MONDAY + DAY);
		await runPlanned(card);
		// The cadence's nudge, as written: the planned one stood down.
		expect(await nudgesOf(card)).toEqual([
			{ at: MONDAY + DAY, body: CARD_TEXT },
		]);
	});

	it("leaves other anchors to the cadence", async () => {
		const card = await toldAndRewritten(WALK_TOOL);
		expect(card).toMatchObject({ anchorKind: "tool" });
		expect(card.nudgeAt).toBeUndefined();

		await cadenceNudgeAt(card, MONDAY + DAY);
		expect(await nudgesOf(card)).toEqual([
			{ at: MONDAY + DAY, body: CARD_TEXT },
		]);
	});
});

describe("one push about the event the morning after (#1110)", () => {
	it("holds the day-after event check-in for an event the follow-up's nudge asks about", async () => {
		const card = await toldAndRewritten(INTERVIEW);

		await sweepAt(Date.UTC(2026, 11, 18, 9));
		expect(await dayAfterCheckIns()).toEqual([]);

		await runPlanned(card);
		expect(await nudgesOf(card)).toHaveLength(1);
	});

	it("sends the day-after event check-in once the follow-up nudges no more", async () => {
		await toldAndRewritten(INTERVIEW);
		// Back on Thursday morning: the card waits in the app, unnudged.
		vi.setSystemTime(Date.UTC(2026, 11, 17, 8));
		await user.t.mutation(api.followUps.markReturn, {});

		await sweepAt(Date.UTC(2026, 11, 18, 9));
		expect(await dayAfterCheckIns()).toHaveLength(1);
	});
});
