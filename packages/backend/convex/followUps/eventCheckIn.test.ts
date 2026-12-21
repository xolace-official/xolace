// @vitest-environment edge-runtime
import batchWorkerTest from "@convex-dev/batch-worker/test";
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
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

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
const captured = vi.hoisted(
	() => [] as { event: string; properties: Record<string, unknown> }[]
);
vi.mock("../posthog", () => ({
	posthog: {
		capture: (
			_ctx: unknown,
			args: { event: string; properties: Record<string, unknown> }
		) => {
			captured.push(args);
			return Promise.resolve();
		},
	},
}));
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../streamSetup", async (orig) => ({
	...(await orig<typeof import("../streamSetup")>()),
	addToXolaceChannel: noopJob(),
}));

vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_test" as never;
		cancel = async () => undefined;
	}
	return { ...real, WorkflowManager };
});

interface Push {
	notification: { body: string; data: Record<string, unknown> };
}
const pushes = vi.hoisted(() => [] as Push[]);
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: (_ctx: unknown, args: Push) => {
		pushes.push(args);
		return Promise.resolve(1);
	},
}));

const model = vi.hoisted(() => ({ reply: '{"items":[]}' }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: () =>
				Promise.resolve({
					content: [{ text: model.reply, type: "text" }],
					id: "msg_1",
					usage: { input_tokens: 1200, output_tokens: 300 },
				}),
		},
	}),
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONDAY = Date.UTC(2026, 11, 14, 12);
const THURSDAY_9AM = Date.UTC(2026, 11, 17, 9);
const FRIDAY_9AM = Date.UTC(2026, 11, 18, 9);
const THURSDAY_ENDS = Date.UTC(2026, 11, 18) - 1;

const VENT = "My interview is Thursday and I'm a mess about it.";
const INTERVIEW = {
	event: { date: "2026-12-17" },
	importance: "high",
	origin: "stated",
	quote: "My interview is Thursday",
	session: 1,
	text: "They have a job interview on Thursday 17 December.",
	type: "upcoming_event",
};

let user: SeededUser;

/** A session card's workflow, which only `cancels` sees cancelled. */
const SESSION_WORKFLOW = "wf_session" as WorkflowId;
let cancels: string[] = [];

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(MONDAY);
	store.clear();
	pushes.length = 0;
	captured.length = 0;
	model.reply = '{"items":[]}';
	user = await asNewUser();
	cancels = [];
	// Imported here: a top-level import runs before the mocks.
	const { workflow } = await import("../followUps");
	const realCancel = workflow.cancel.bind(workflow);
	vi.spyOn(workflow, "cancel").mockImplementation(async (ctx, workflowId) => {
		cancels.push(workflowId);
		if (workflowId !== SESSION_WORKFLOW) {
			await realCancel(ctx, workflowId);
		}
	});
	await cancelWelcome(user.root);
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
	workpoolTest.register(user.root, "outreachPush");
	user.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	await setNotifications({
		enabled: true,
		gentleReturn: true,
		timezone: "Europe/London",
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

async function setNotifications(
	notifications: Partial<Doc<"preferences">["notifications"]>
) {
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
			notifications: { ...p.notifications, ...notifications },
		});
	});
}

// Runs what's due within the next minute, leaving later jobs (a card's
// expiry at the end of its day) waiting.
async function settle() {
	for (let i = 0; i < 60; i++) {
		vi.advanceTimersByTime(SECOND);
		await user.root.finishInProgressScheduledFunctions();
	}
}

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

async function toldOfInterview(): Promise<Id<"memory_items">> {
	model.reply = JSON.stringify({ items: [INTERVIEW] });
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: Date.now(),
		mirrorText: "That sounds like a lot.",
		rawInput: VENT,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		riskFlag: false,
	});
	await cancelPending();
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	model.reply = '{"items":[]}';
	const item = await user.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect()).find(
			(i) => i.type === "upcoming_event"
		)
	);
	if (!item) {
		throw new Error("no upcoming event kept");
	}
	return item._id;
}

async function sweepAt(at: number) {
	vi.setSystemTime(at);
	await user.root.mutation(internal.memory.checkIns.sweep, {});
	await settle();
}

// Imported late: the gate pulls in `../rag`, which the mocks above replace.
const talkMemory = async () => {
	const { openMemory } = await import("../memory/gate");
	return await user.root.run((ctx) =>
		openMemory(ctx, user.profileId, "talk", Date.now())
	);
};

const cards = () =>
	user.root.run((ctx) => ctx.db.query("follow_up_cards").collect());

const cardOf = (cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

async function onlyCard(): Promise<Doc<"follow_up_cards">> {
	const [card, ...more] = await cards();
	if (!card || more.length) {
		throw new Error(`expected one card, found ${more.length + (card ? 1 : 0)}`);
	}
	return card;
}

const waitingCard = () =>
	user.t.query(api.followUps.waiting.getWaitingCard, { now: Date.now() });

/** The card a push names, as its check-in reads it. */
const namedCard = (cardId: Id<"follow_up_cards">) =>
	user.t.query(api.followUps.waiting.getWaitingCard, {
		cardId,
		now: Date.now(),
	});

const answer = (
	cardId: Id<"follow_up_cards">,
	anchorAnswer: Doc<"follow_up_cards">["anchorAnswer"],
	response: "lighter" | "still_here" | "heavier"
) =>
	user.t.mutation(api.followUps.resolveCard, {
		anchorAnswer,
		cardId,
		response,
	});

async function seedTool(
	usedAt: number,
	name = "your walk round the block"
): Promise<Id<"memory_items">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: usedAt - DAY,
		state: "completed",
	});
	return await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: usedAt - DAY,
			emotionalProfileId: user.profileId,
			importance: 0.5,
			lastSeenAt: usedAt,
			latest: true,
			origin: "stated",
			quote: "the walk round the block helped",
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text: "A walk round the block helps them.",
			tool: {
				name,
				steps: ["Step outside"],
				whenToUse: "before something big",
			},
			type: "tool",
			usedAt,
			version: 1,
		})
	);
}

/** A session's card made the usual way, as the morning's session ends. */
async function newSessionCard(): Promise<void> {
	const sessionId = await seedSession(user.root, user.profileId, {
		requiresFollowUp: true,
		state: "completed",
	});
	await user.root.mutation(internal.followUps.createAndStart, {
		cardText: "Something new.",
		emotionalProfileId: user.profileId,
		escalationDerived: false,
		sessionId,
		signals: {
			confirmationState: null,
			granularLabel: null,
			intensity: 3,
			primaryEmotion: null,
			safeguardLevel: null,
		},
	});
	// Its gap over, it waits as a newer card than the check-in's.
	await user.root.run(async (ctx) => {
		const card = (await ctx.db.query("follow_up_cards").collect()).find(
			(c) => c.sessionId === sessionId
		);
		if (card) {
			await ctx.db.patch("follow_up_cards", card._id, {
				createdAt: Date.now() + 1,
				readyAt: Date.now() + 1,
				status: "ready",
			});
		}
	});
}

async function sessionCardOn(
	itemId: Id<"memory_items">,
	status: "pending" | "ready",
	tier: "elevated" | "standard" = "standard",
	{ createdAt = Date.now() }: { createdAt?: number } = {}
): Promise<Id<"follow_up_cards">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	return await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			anchorDate: "2026-12-17",
			anchorItemId: itemId,
			anchorKind: "event",
			anchorQuestion: "How are you feeling about the interview?",
			anchorQuestionAfter: "How did the interview go?",
			cardText: "How is it sitting with you?",
			createdAt,
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			...(status === "ready" ? { readyAt: Date.now() } : {}),
			sessionId,
			status,
			tier,
			workflowId: SESSION_WORKFLOW,
		})
	);
}

const creditsOf = (cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) =>
		ctx.db
			.query("memory_outcome_events")
			.withIndex("by_cardId", (q) => q.eq("cardId", cardId))
			.collect()
	);

describe("an event check-in's card (#1249)", () => {
	it("is made as the morning-of check-in goes, and its push opens it", async () => {
		const itemId = await toldOfInterview();

		await sweepAt(THURSDAY_9AM);

		const card = await onlyCard();
		expect(card).toMatchObject({
			anchorDate: "2026-12-17",
			anchorItemId: itemId,
			anchorKind: "event",
			checkInKind: "day_of",
			origin: "event_check_in",
			status: "ready",
		});
		expect(card.sessionId).toBeUndefined();
		expect(card.workflowId).toBeUndefined();
		expect(pushes).toHaveLength(1);
		expect(pushes[0]?.notification.data).toMatchObject({
			cardId: card._id,
			type: "gentle_return",
		});

		const waiting = await waitingCard();
		expect(waiting).toMatchObject({
			_id: card._id,
			checkInKind: "day_of",
			origin: "event_check_in",
		});
		expect(waiting?.anchor?.question).toBe(
			"Today's the day you mentioned. How are you feeling about it?"
		);
		expect(waiting?.anchor?.answers.map((a) => a.label)).toEqual([
			"Steady enough",
			"Nervous",
			"Dreading it",
			"It got moved",
		]);
	});

	it("is never made for a push held back", async () => {
		// Awake 07:00–08:00 only: the 09:00 push waits for Friday's 07:00,
		// past its day, while memory still holds the interview.
		await setNotifications({
			quietWindow: { dontReachAfter: 8, dontReachBefore: 7 },
			timezone: "UTC",
		});
		const itemId = await toldOfInterview();
		vi.setSystemTime(THURSDAY_9AM);
		await user.root.mutation(internal.memory.checkIns.sweep, {});

		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(pushes).toEqual([]);
		expect(await cards()).toEqual([]);
		const held = await user.root.run(async (ctx) => ({
			item: await ctx.db.get("memory_items", itemId),
			outreach: await ctx.db.query("outreach").collect(),
		}));
		expect(held.item?.status).not.toBe("forgotten");
		expect(held.outreach).toEqual([
			expect.objectContaining({
				intent: "event_check_in",
				suppressedReason: "moment_passed",
			}),
		]);
	});

	it("opens a session's open card on the same event and day instead", async () => {
		const itemId = await toldOfInterview();
		// Made moments before the push: well inside its same-sitting gap.
		const sessionCard = await sessionCardOn(itemId, "pending", "standard", {
			createdAt: THURSDAY_9AM - 10 * MINUTE,
		});
		await sweepAt(THURSDAY_9AM);

		expect(pushes[0]?.notification.data.cardId).toBe(sessionCard);
		// Left pending as the push goes, marked once it was sent.
		expect(await cardOf(sessionCard)).toMatchObject({
			checkInSentAt: expect.any(Number),
			status: "pending",
		});
		// Not waiting yet, but the push's own read finds it.
		expect(await waitingCard()).toBeNull();
		expect((await namedCard(sessionCard))?._id).toBe(sessionCard);

		// Opening the push is the return, with no same-sitting gap.
		await user.t.mutation(api.followUps.markReturn, { cardId: sessionCard });
		expect((await cardOf(sessionCard))?.status).toBe("ready");
		expect(cancels).toEqual([SESSION_WORKFLOW]);
		expect((await waitingCard())?._id).toBe(sessionCard);
	});

	it("loses the mark when It got moved re-dates the session's card", async () => {
		const itemId = await toldOfInterview();
		const sessionCard = await sessionCardOn(itemId, "pending", "standard", {
			createdAt: THURSDAY_9AM - 10 * MINUTE,
		});
		await sweepAt(THURSDAY_9AM);
		const moved = await user.t.mutation(api.followUps.eventMove.moveEvent, {
			cardId: sessionCard,
			date: "2026-12-19",
		});
		expect(moved.outcome).toBe("moved");
		expect(await cardOf(sessionCard)).not.toHaveProperty("checkInSentAt");

		// Opening the app now is no return for the old day's check-in: the
		// card waits out its same-sitting gap as any other.
		await user.t.mutation(api.followUps.markReturn, {});
		expect(await cardOf(sessionCard)).toMatchObject({
			anchorDate: "2026-12-19",
			status: "pending",
		});
		expect(cancels).toEqual([]);
	});

	it("stays unmarked when a send about the old day settles after It got moved (#1279 review)", async () => {
		const itemId = await toldOfInterview();
		const sessionCard = await sessionCardOn(itemId, "pending", "standard", {
			createdAt: THURSDAY_9AM - 10 * MINUTE,
		});
		await sweepAt(THURSDAY_9AM);
		await user.t.mutation(api.followUps.eventMove.moveEvent, {
			cardId: sessionCard,
			date: "2026-12-19",
		});

		// Another channel's send of the same check-in settles late.
		const { markCheckInSent } = await import("./eventCheckIn");
		const [outreach] = await user.root.run((ctx) =>
			ctx.db.query("outreach").collect()
		);
		if (!outreach) {
			throw new Error("no outreach");
		}
		await user.root.run((ctx) => markCheckInSent(ctx, outreach._id));

		expect(await cardOf(sessionCard)).not.toHaveProperty("checkInSentAt");
	});

	it("is the return a shipped build's open makes, only once its check-in was sent", async () => {
		const itemId = await toldOfInterview();
		const sessionCard = await sessionCardOn(itemId, "pending", "standard", {
			createdAt: THURSDAY_9AM - 10 * MINUTE,
		});
		vi.setSystemTime(THURSDAY_9AM - 5 * MINUTE);

		// Shipped builds land on Today and mark the return with no card.
		await user.t.mutation(api.followUps.markReturn, {});
		expect((await cardOf(sessionCard))?.status).toBe("pending");

		await sweepAt(THURSDAY_9AM);
		await user.t.mutation(api.followUps.markReturn, {});

		expect((await cardOf(sessionCard))?.status).toBe("ready");
		expect(cancels).toEqual([SESSION_WORKFLOW]);
	});

	it("makes the return as it's shown, when the return didn't land first", async () => {
		const itemId = await toldOfInterview();
		const sessionCard = await sessionCardOn(itemId, "pending");
		await sweepAt(THURSDAY_9AM);

		await user.t.mutation(api.followUps.markShown, { cardId: sessionCard });

		expect((await cardOf(sessionCard))?.status).toBe("shown");
		expect(cancels).toEqual([SESSION_WORKFLOW]);
	});

	it("never opens a pending card by name that no check-in was sent about", async () => {
		const itemId = await toldOfInterview();
		const sessionCard = await sessionCardOn(itemId, "pending", "standard", {
			createdAt: THURSDAY_9AM - 10 * MINUTE,
		});
		vi.setSystemTime(THURSDAY_9AM - 5 * MINUTE);

		expect(await namedCard(sessionCard)).toBeNull();
		await user.t.mutation(api.followUps.markReturn, { cardId: sessionCard });

		expect((await cardOf(sessionCard))?.status).toBe("pending");
		expect(cancels).toEqual([]);
	});

	it("leaves a session's card to its own workflow when its push is ignored", async () => {
		const itemId = await toldOfInterview();
		const sessionCard = await sessionCardOn(itemId, "pending", "elevated");
		await sweepAt(THURSDAY_9AM);
		expect(pushes[0]?.notification.data.cardId).toBe(sessionCard);

		vi.setSystemTime(THURSDAY_ENDS + HOUR);
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect((await cardOf(sessionCard))?.status).toBe("pending");

		// Its workflow's expiry still acts on it.
		await user.root.mutation(internal.followUps.markCardExpired, {
			workflowId: SESSION_WORKFLOW,
		});
		expect((await cardOf(sessionCard))?.status).toBe("expired");
		// And a later, lower-tier session's follow-up is made, not refused.
		await newSessionCard();
		expect((await cards()).filter((c) => c.status !== "expired")).toEqual([
			expect.objectContaining({ tier: "standard" }),
		]);
	});

	it("is the card its push opens while a newer card waits too", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const { _id } = await onlyCard();
		await newSessionCard();

		const named = await user.t.query(api.followUps.waiting.getWaitingCard, {
			cardId: _id,
			now: Date.now(),
		});

		expect(named?._id).toBe(_id);
		expect((await waitingCard())?._id).not.toBe(_id);
	});

	it("lists in You's Follow-ups as an event check-in, with its kind", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);

		const open = await user.t.query(api.followUps.profileOpenCards, {});

		expect(open.waiting).toEqual([
			expect.objectContaining({
				checkInKind: "day_of",
				origin: "event_check_in",
			}),
		]);
	});

	it("stays open when a new session makes its own card", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const { _id } = await onlyCard();

		await newSessionCard();

		expect((await cardOf(_id))?.status).toBe("ready");
		expect(await cards()).toHaveLength(2);
	});

	it("opens a session's card on an older version of the event (#1249 review)", async () => {
		const itemId = await toldOfInterview();
		const sessionCard = await sessionCardOn(itemId, "pending");
		// Seen again: a newer version of the event takes over its check-ins.
		await user.root.run(async (ctx) => {
			const item = await ctx.db.get("memory_items", itemId);
			if (!item) {
				throw new Error("no event");
			}
			const { _creationTime, _id, ...rest } = item;
			const newer = await ctx.db.insert("memory_items", {
				...rest,
				chainId: _id,
				version: item.version + 1,
			});
			await ctx.db.patch("memory_items", _id, { latest: false });
			for (const row of await ctx.db.query("event_check_ins").collect()) {
				await ctx.db.patch("event_check_ins", row._id, { itemId: newer });
			}
		});

		await sweepAt(THURSDAY_9AM);

		expect((await cards()).map((c) => c._id)).toEqual([sessionCard]);
	});

	it("closes unanswered when It got moved, out of Waiting, and the new day gets its own check-in", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const { _id } = await onlyCard();

		const moved = await user.t.mutation(api.followUps.eventMove.moveEvent, {
			cardId: _id,
			date: "2026-12-19",
		});

		expect(moved.outcome).toBe("moved");
		expect(await cardOf(_id)).toMatchObject({
			anchorDate: "2026-12-19",
			movedAt: expect.any(Number),
			status: "expired",
		});
		expect(await waitingCard()).toBeNull();
		const open = await user.t.query(api.followUps.profileOpenCards, {});
		expect(open).toEqual({ upcoming: [], waiting: [] });

		// The new day's sweep opens a fresh card of its own.
		const SATURDAY_9AM = Date.UTC(2026, 11, 19, 9);
		await sweepAt(SATURDAY_9AM);
		const fresh = (await cards()).find((c) => c._id !== _id);
		expect(fresh).toMatchObject({
			anchorDate: "2026-12-19",
			checkInKind: "day_of",
			origin: "event_check_in",
			status: "ready",
		});
		expect(pushes.at(-1)?.notification.data.cardId).toBe(fresh?._id);
		expect(await cardOf(_id)).toMatchObject({ status: "expired" });
	});

	it("refuses an older build's answer on a moved card, keeping nothing (#1249 review)", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		await sweepAt(FRIDAY_9AM);
		const dayAfter = (await cards()).find((c) => c.checkInKind === "day_after");
		if (!dayAfter) {
			throw new Error("no morning-after card");
		}
		const { _id } = dayAfter;
		// It didn't happen yesterday: it's today, so an answer would be today's.
		await user.t.mutation(api.followUps.eventMove.moveEvent, {
			cardId: _id,
			date: "2026-12-18",
		});
		captured.length = 0;

		// An older build kept the check-in on screen and answers it, as it
		// always has: resolveCard with the card, its answer and response.
		const outcome = await user.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "nervous",
			cardId: _id,
			response: "still_here",
		});
		await settle();

		expect(outcome).toBe("closed");
		expect(await cardOf(_id)).toMatchObject({ status: "expired" });
		expect(await cardOf(_id)).not.toHaveProperty("userResponse");
		// The event on its new day, as the move kept it: nothing stamped.
		const events = await user.root.run(async (ctx) =>
			(await ctx.db.query("memory_items").collect()).filter(
				(i) => i.type === "upcoming_event"
			)
		);
		expect(events.find((i) => i.latest)?.event?.date).toBe("2026-12-18");
		for (const event of events) {
			expect(event.askedBefore).toBeUndefined();
			expect(event.askedAfter).toBeUndefined();
		}
		expect(captured.filter((c) => c.event === "follow_up_resolved")).toEqual(
			[]
		);
	});

	it("closes with its push's window, unanswered", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const { _id } = await onlyCard();

		vi.advanceTimersByTime(THURSDAY_ENDS - HOUR - Date.now());
		await user.root.finishInProgressScheduledFunctions();
		expect((await cardOf(_id))?.status).toBe("ready");

		vi.advanceTimersByTime(2 * HOUR);
		await user.root.finishInProgressScheduledFunctions();
		expect((await cardOf(_id))?.status).toBe("expired");
	});

	it("gives way, unanswered, to the morning after's card", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const dayOf = await onlyCard();
		// The day's end passed unheard: its expiry hadn't run.
		await cancelPending();

		await sweepAt(FRIDAY_9AM);

		const all = await cards();
		expect(all).toHaveLength(2);
		expect((await cardOf(dayOf._id))?.status).toBe("superseded");
		expect(all.find((c) => c._id !== dayOf._id)).toMatchObject({
			checkInKind: "day_after",
			status: "ready",
		});
		const waiting = await waitingCard();
		expect(waiting?.checkInKind).toBe("day_after");
		expect(waiting?.anchor?.question).toBe("How did it go?");
		expect(waiting?.anchor?.answers.map((a) => a.label)).toEqual([
			"It went well",
			"Mixed",
			"It was hard",
			"It got moved",
		]);
	});
});

describe("answering an event check-in (#1249)", () => {
	it("keeps no bracing answer given days before the event (#1249 review)", async () => {
		const itemId = await toldOfInterview();
		const card = await sessionCardOn(itemId, "ready");

		await answer(card, "nervous", "still_here");
		await settle();

		const item = await user.root.run((ctx) =>
			ctx.db.get("memory_items", itemId)
		);
		expect(item?.askedBefore).toBeUndefined();
	});

	it("keeps the morning's answer for Talk that day, and still asks the morning after", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const dayOf = await onlyCard();

		await answer(dayOf._id, "dreading_it", "heavier");
		await settle();

		const item = await user.root.run(async (ctx) =>
			(await ctx.db.query("memory_items").collect()).find(
				(i) => i.type === "upcoming_event"
			)
		);
		expect(item?.askedBefore).toMatchObject({
			answer: "dreading_it",
			cardId: dayOf._id,
			date: "2026-12-17",
		});
		const talk = await talkMemory();
		expect(talk.profile).toContain(
			"earlier today they checked in: dreading it"
		);

		vi.setSystemTime(FRIDAY_9AM);
		const tomorrow = await talkMemory();
		expect(tomorrow.profile).not.toContain("earlier today");

		await sweepAt(FRIDAY_9AM);
		expect(pushes).toHaveLength(2);
		expect((await cards()).map((c) => c.checkInKind).sort()).toEqual([
			"day_after",
			"day_of",
		]);
	});

	it("credits nothing for the morning of's answer, even a tool used since its card", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const dayOf = await onlyCard();
		await seedTool(THURSDAY_9AM + HOUR);
		vi.setSystemTime(THURSDAY_9AM + 2 * HOUR);

		await answer(dayOf._id, "steady_enough", "lighter");
		await settle();

		expect(await creditsOf(dayOf._id)).toEqual([]);
	});

	it("credits a tool used early on the event's day from the morning after", async () => {
		await toldOfInterview();
		// Before the morning of's card: the morning after's window opens at
		// the start of the event's day.
		const walk = await seedTool(THURSDAY_9AM - 2 * HOUR);
		await sweepAt(THURSDAY_9AM);
		const dayOf = await onlyCard();
		await answer(dayOf._id, "steady_enough", "lighter");
		await settle();
		expect(await creditsOf(dayOf._id)).toEqual([]);

		await sweepAt(FRIDAY_9AM);
		const dayAfter = (await cards()).find((c) => c.checkInKind === "day_after");
		if (!dayAfter) {
			throw new Error("no morning-after card");
		}
		await answer(dayAfter._id, "went_well", "lighter");
		await settle();

		expect(await creditsOf(dayAfter._id)).toMatchObject([
			{ answer: "lighter", itemId: walk },
		]);
		expect(
			captured
				.filter((c) => c.event === "follow_up_resolved")
				.map((c) => c.properties)
		).toEqual([
			expect.objectContaining({
				anchor_answer: "steady_enough",
				check_in_kind: "day_of",
				nudge_channel: "push",
				origin: "event_check_in",
			}),
			expect.objectContaining({
				anchor_answer: "went_well",
				check_in_kind: "day_after",
				nudge_channel: "push",
				origin: "event_check_in",
			}),
		]);
	});
});

const SUNDAY_6PM = Date.UTC(2026, 11, 20, 18);

async function seedMoment(dueAt = SUNDAY_6PM): Promise<Id<"memory_items">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: Date.now(),
		state: "completed",
	});
	return await user.root.run(async (ctx) => {
		const itemId = await ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.5,
			lastSeenAt: Date.now(),
			latest: true,
			moment: { every: "week", on: 0, part: "evening" },
			origin: "inferred",
			seenOn: ["2026-11-29", "2026-12-06", "2026-12-13"],
			sessionId,
			sightings: 3,
			source: { kind: "session" },
			status: "suggested",
			text: "Sunday evenings tend to weigh on them.",
			type: "anticipated_moment",
			version: 1,
		});
		await ctx.db.insert("event_check_ins", {
			date: "2026-12-20",
			dueAt,
			emotionalProfileId: user.profileId,
			itemId,
		});
		return itemId;
	});
}

describe("a moment check-in's card (#1249)", () => {
	it("asks the moment's question with no It got moved, and Don't check in about this declines the moment", async () => {
		const itemId = await seedMoment();
		await sweepAt(SUNDAY_6PM);

		const card = await onlyCard();
		expect(card).toMatchObject({
			checkInKind: "moment",
			origin: "event_check_in",
		});
		const waiting = await waitingCard();
		expect(waiting?.anchor?.question).toBe(
			"Sunday evenings have come up a few times. How’s tonight sitting with you?"
		);
		expect(waiting?.anchor?.answers.map((a) => a.label)).toEqual([
			"Steady enough",
			"Nervous",
			"Dreading it",
		]);

		const other = await asNewUser(2, user.root);
		expect(
			await other.t.mutation(api.followUps.eventCheckIn.decline, {
				cardId: card._id,
			})
		).toBe("gone");

		expect(
			await user.t.mutation(api.followUps.eventCheckIn.decline, {
				cardId: card._id,
			})
		).toBe("declined");
		await settle();

		const after = await user.root.run(async (ctx) => ({
			card: await ctx.db.get("follow_up_cards", card._id),
			item: await ctx.db.get("memory_items", itemId),
			planned: await ctx.db.query("event_check_ins").collect(),
		}));
		expect(after.card).toMatchObject({
			status: "resolved",
			userResponse: "dismissed",
		});
		expect(after.item?.status).toBe("declined");
		expect(after.planned).toEqual([]);
		expect(await waitingCard()).toBeNull();
		// Its event reads the moment it declined, apart from a close from You.
		expect(
			captured
				.filter((c) => c.event === "follow_up_resolved")
				.map((c) => c.properties)
		).toEqual([
			expect.objectContaining({
				anchor_kind: "event",
				check_in_kind: "moment",
				declined: true,
				response: "dismissed",
			}),
		]);
	});

	it("closes the card but declines nothing once memory lets the moment go (#1249 review)", async () => {
		const itemId = await seedMoment();
		await sweepAt(SUNDAY_6PM);
		const card = await onlyCard();
		await user.t.mutation(api.memory.remember.forget, { itemId });

		expect(
			await user.t.mutation(api.followUps.eventCheckIn.decline, {
				cardId: card._id,
			})
		).toBe("gone");
		expect(["ready", "shown"]).not.toContain((await cardOf(card._id))?.status);
		// Nothing was declined, so its event says none was.
		expect(
			captured.find((c) => c.event === "follow_up_resolved")?.properties
		).not.toHaveProperty("declined");
	});

	it("stays open while a late evening's push may still go, past midnight (#1249 review)", async () => {
		const sundayAt11pm = Date.UTC(2026, 11, 20, 23);
		await seedMoment(sundayAt11pm);
		await sweepAt(sundayAt11pm);
		const { _id } = await onlyCard();

		vi.advanceTimersByTime(90 * 60 * 1000);
		await user.root.finishInProgressScheduledFunctions();
		expect((await cardOf(_id))?.status).toBe("ready");
		// Past midnight it still asks the moment's own question (#1279 review).
		expect((await waitingCard())?.anchor?.answers.map((a) => a.label)).toEqual([
			"Steady enough",
			"Nervous",
			"Dreading it",
		]);

		vi.advanceTimersByTime(2 * HOUR);
		await user.root.finishInProgressScheduledFunctions();
		expect((await cardOf(_id))?.status).toBe("expired");
	});

	it("credits nothing for a moment's answer", async () => {
		await seedMoment();
		await sweepAt(SUNDAY_6PM);
		const card = await onlyCard();
		await seedTool(SUNDAY_6PM + HOUR);
		vi.setSystemTime(SUNDAY_6PM + 2 * HOUR);

		await answer(card._id, "steady_enough", "lighter");
		await settle();

		expect(await creditsOf(card._id)).toEqual([]);
	});

	it("credits the tool a What helped? pick names on a moment's card, and only that one", async () => {
		await seedMoment();
		await sweepAt(SUNDAY_6PM);
		const card = await onlyCard();
		// A tool used since the card: the guess its answer alone never credits.
		await seedTool(SUNDAY_6PM + HOUR);
		const picked = await seedTool(SUNDAY_6PM - 3 * DAY, "your breathing");
		vi.setSystemTime(SUNDAY_6PM + 2 * HOUR);

		await answer(card._id, "steady_enough", "lighter");
		await settle();
		expect(await creditsOf(card._id)).toEqual([]);

		const outcome = await user.t.mutation(api.followUps.whatHelped.pick, {
			cardId: card._id,
			toolId: picked,
		});
		await settle();

		expect(outcome).toBe("picked");
		expect(await creditsOf(card._id)).toEqual([
			expect.objectContaining({ answer: "lighter", itemId: picked }),
		]);
	});

	it("credits a What helped? pick on the morning of, and Undo takes it back to nothing", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const { _id } = await onlyCard();
		await seedTool(THURSDAY_9AM + HOUR);
		const picked = await seedTool(THURSDAY_9AM - 3 * DAY, "your breathing");
		vi.setSystemTime(THURSDAY_9AM + 2 * HOUR);
		await answer(_id, "steady_enough", "lighter");
		await settle();
		const weightOf = async () =>
			(await user.root.run((ctx) => ctx.db.get("memory_items", picked)))
				?.importance;

		await user.t.mutation(api.followUps.whatHelped.pick, {
			cardId: _id,
			toolId: picked,
		});
		await settle();
		expect(await creditsOf(_id)).toEqual([
			expect.objectContaining({ answer: "lighter", itemId: picked }),
		]);
		expect(await weightOf()).toBeGreaterThan(0.5);

		await user.t.mutation(api.followUps.whatHelped.undoPick, { cardId: _id });
		await settle();

		expect(await creditsOf(_id)).toEqual([]);
		expect(await weightOf()).toBe(0.5);
	});

	it("offers no What helped? on a moved card an older build answered", async () => {
		await toldOfInterview();
		await sweepAt(THURSDAY_9AM);
		const { _id } = await onlyCard();
		await seedTool(THURSDAY_9AM - DAY, "your breathing");
		await user.t.mutation(api.followUps.eventMove.moveEvent, {
			cardId: _id,
			date: "2026-12-19",
		});

		// The older build kept the check-in on screen and answers it.
		const refused = await answer(_id, "steady_enough", "lighter");
		const offered = await user.t.query(api.followUps.whatHelped.get, {
			answer: "steady_enough",
			cardId: _id,
			now: Date.now(),
		});

		expect(refused).toBe("closed");
		expect(offered).toBeNull();
	});

	it("still offers What helped? at once on a superseded session card answered in the app", async () => {
		const itemId = await toldOfInterview();
		const sessionCard = await sessionCardOn(itemId, "ready");
		await seedTool(Date.now() + HOUR, "your breathing");
		vi.setSystemTime(Date.now() + 2 * HOUR);
		await newSessionCard();
		expect((await cardOf(sessionCard))?.status).toBe("superseded");
		const whatHelped = () =>
			user.t.query(api.followUps.whatHelped.get, {
				answer: "steady_enough",
				cardId: sessionCard,
				now: Date.now(),
			});

		// Asked as they answer, before the answer is saved, and after.
		expect((await whatHelped())?.tools).toEqual([
			expect.objectContaining({ name: "your breathing" }),
		]);
		expect(await answer(sessionCard, "steady_enough", "lighter")).toBe(
			"accepted"
		);
		expect((await whatHelped())?.tools).toEqual([
			expect.objectContaining({ name: "your breathing" }),
		]);
	});
});
