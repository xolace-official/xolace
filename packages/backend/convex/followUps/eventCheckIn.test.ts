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
const MONDAY = Date.UTC(2026, 11, 14, 12);
const THURSDAY_9AM = Date.UTC(2026, 11, 17, 9);
const FRIDAY_9AM = Date.UTC(2026, 11, 18, 9);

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
	const { workflow } = await import("./cadence");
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
});
