// @vitest-environment edge-runtime
/**
 * The gentle return asks how a passed event went (#1113). Driven through the
 * real path: a session tells of the event and memory reads it (extraction,
 * and the follow-up's start and rewrite where a card anchors on it), then
 * the gentle return cron and the generator it schedules, with the model the
 * only stand-in (the workflow's start and cancel are faked; RAG is the
 * in-memory fake). Delivery is not run: what goes out is the outreach row.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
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
import { PASSED_EVENT_CONTENT } from "./gentleReturnEvent";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const plus = vi.hoisted(() => ({ on: true }));
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));
vi.mock("../jobs/profileStats", () => ({ updateAfterSession: noopJob() }));
vi.mock("../ai/reflectionAgent/trigger", () => ({
	onSessionComplete: noopJob(),
}));
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: () => Promise.resolve(),
}));
vi.mock("../streamSetup", async (orig) => ({
	...(await orig<typeof import("../streamSetup")>()),
	addToXolaceChannel: noopJob(),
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

const LINE = "How did your job interview go? No pressure, I'm around.";
const model = vi.hoisted(() => ({
	items: '{"items":[]}',
	line: "",
	writes: [] as { system: string; user: string }[],
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (req: { messages: { content: string }[]; system?: unknown }) => {
				const user = req.messages[0].content;
				const system = typeof req.system === "string" ? req.system : "";
				let text = model.items;
				if (system.startsWith("You write one short notification line")) {
					model.writes.push({ system, user });
					text = model.line;
				} else if (user.startsWith("Write the question")) {
					text =
						"Before: How are you feeling about Thursday's interview?\nAfter: How did Thursday's interview go?";
				} else if (user.startsWith("Write the check-in")) {
					text = "Work was loud on Monday. How is it sitting now?";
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

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Monday 14 December 2026, noon in London (GMT). */
const MONDAY = Date.UTC(2026, 11, 14, 12);
/** Thursday 17 December, noon: the interview's day. */
const THURSDAY = Date.UTC(2026, 11, 17, 12);
/** Saturday 19 December, 13:00: two days after it. */
const SATURDAY = Date.UTC(2026, 11, 19, 13);

/** Told on its own day: it plans no event check-ins. */
const TOLD_TODAY = {
	event: { date: "2026-12-17", name: "your job interview" },
	importance: "high",
	origin: "stated",
	quote: "My interview is today",
	session: 1,
	text: "They have a job interview today, Thursday 17 December.",
	type: "upcoming_event",
};
/** Told on Monday, for Thursday: its event check-ins are planned. */
const TOLD_MONDAY = {
	...TOLD_TODAY,
	quote: "My interview is Thursday",
	text: "They have a job interview on Thursday 17 December.",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(THURSDAY);
	store.clear();
	h.captured = [];
	plus.on = true;
	model.items = '{"items":[]}';
	model.line = LINE;
	model.writes = [];
	user = await asNewUser();
	await cancelWelcome(user.root);
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
	workpoolTest.register(user.root, "outreachPush");
	user.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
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
			notifications: {
				...p.notifications,
				enabled: true,
				gentleReturn: true,
				timezone: "Europe/London",
			},
		});
	});
});

const setTimezone = (timezone: string) =>
	user.root.run(async (ctx) => {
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

afterEach(() => {
	vi.useRealTimers();
});

/** Run what is due within the next minute, keeping the test's time. */
async function settle() {
	const now = Date.now();
	await user.root.finishAllScheduledFunctions(() =>
		vi.advanceTimersByTime(MINUTE)
	);
	vi.setSystemTime(now);
}

/** Cancel what is pending (the session's own jobs, a delivery queued). */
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
 * A finished session that told of the event, read by memory now. With a
 * follow-up, its card (anchored on the event when told ahead of its day).
 */
async function tell(
	event: Record<string, unknown>,
	{ followUp = false } = {}
): Promise<Id<"sessions">> {
	model.items = JSON.stringify({ items: [event] });
	const sessionId = await seedSession(user.root, user.profileId, {
		confirmationState: "confirmed",
		createdAt: Date.now(),
		mirrorText: "That sounds like a lot to carry.",
		rawInput: `${event.quote} and I'm a mess about it.`,
		requiresFollowUp: followUp,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, { intensity: 6 });
	if (followUp) {
		await user.root.action(internal.followUps.startFollowUpWorkflow, {
			sessionId,
		});
	}
	await cancelPending();
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await settle();
	model.items = '{"items":[]}';
	return sessionId;
}

/** Their event, as kept: its newest version. */
const theEvent = async (): Promise<Doc<"memory_items">> => {
	const items = await user.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect()).filter(
			(i) => i.type === "upcoming_event" && i.latest
		)
	);
	expect(items).toHaveLength(1);
	return items[0];
};

const patchEvent = async (patch: Partial<Doc<"memory_items">>) => {
	const item = await theEvent();
	await user.root.run((ctx) => ctx.db.patch("memory_items", item._id, patch));
};

/** They last came by `ago` before now, over `sessions` sessions in all. */
const lapsed = (sessions = 5, ago = 2 * DAY + HOUR) =>
	user.root.run((ctx) =>
		ctx.db.patch("emotional_profiles", user.profileId, {
			lastSessionAt: Date.now() - ago,
			sessionCount: sessions,
		})
	);

/** The generator runs the gentle return cron scheduled, by their args. */
const generationsScheduled = async () =>
	(
		await user.root.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect()
		)
	)
		.filter(
			(f) =>
				f.state.kind === "pending" && f.name.includes("generateNotification")
		)
		.map((f) => f.args[0] as Record<string, unknown>);

/**
 * The gentle return cron at the time set, then the generator it scheduled,
 * in place of the scheduler: the outreach it queued, or null for none.
 */
async function gentleReturn(): Promise<Doc<"outreach"> | null> {
	await cancelPending();
	await user.root.mutation(
		internal.jobs.notificationTriggers.checkGentleReturn,
		{}
	);
	const runs = await generationsScheduled();
	await cancelPending();
	if (!runs.length) {
		return null;
	}
	expect(runs).toHaveLength(1);
	const before = new Set((await outreachRows()).map((o) => o._id));
	await user.root.action(
		internal.ai.generateNotification.generate,
		runs[0] as never
	);
	await cancelPending();
	const added = (await outreachRows()).filter((o) => !before.has(o._id));
	expect(added).toHaveLength(1);
	return added[0];
}

const outreachRows = () =>
	user.root.run((ctx) => ctx.db.query("outreach").collect());

/** A gentle return that asks about no event: the line it always wrote. */
const expectGeneric = (o: Doc<"outreach"> | null) => {
	expect(o).toMatchObject({ intent: "gentle_return" });
	expect(o?.provenance?.passedEvent).toBeUndefined();
	expect(o?.moment).toBeUndefined();
	expect(o?.variants).toBeUndefined();
};

describe("a gentle return asks how a passed event went", () => {
	it("names it on push for Plus, in the model's words, and never on Telegram", async () => {
		await tell(TOLD_TODAY);
		expect(
			await user.root.run((ctx) => ctx.db.query("event_check_ins").collect())
		).toEqual([]);
		vi.setSystemTime(SATURDAY);
		await lapsed();
		const item = await theEvent();

		const o = await gentleReturn();

		expect(o).toMatchObject({
			content: { body: LINE },
			intent: "gentle_return",
			moment: {
				cameBackFrom: SATURDAY,
				itemId: item._id,
				kind: "memory_item",
				// The end of Sunday 20th: the last day the event is kept.
				until: Date.UTC(2026, 11, 21) - 1,
			},
			provenance: {
				generatedBy: "haiku_personalized",
				passedEvent: "named",
			},
			variants: { telegram: PASSED_EVENT_CONTENT },
		});
		// The writer gets its name and how long ago, never the item's words.
		expect(model.writes).toHaveLength(1);
		const [write] = model.writes;
		expect(write.user).toContain("your job interview, 2 days ago");
		expect(write.system).toContain("Ask how your job interview went");
		expect(write.system).not.toContain("No questions unless");
		expect(write.user + write.system).not.toContain("Thursday 17 December");
		// Analytics says it asked, by name, with no event text.
		const routed = h.captured.find((c) => c.event === "outreach_routed");
		expect(routed?.properties).toMatchObject({ passed_event: "named" });
		expect(JSON.stringify(routed)).not.toContain("interview");
	});

	it("leaves it unnamed for a free user, and no model sees it", async () => {
		plus.on = false;
		await tell(TOLD_TODAY);
		vi.setSystemTime(SATURDAY);
		await lapsed();

		const o = await gentleReturn();

		expect(o).toMatchObject({
			content: PASSED_EVENT_CONTENT,
			provenance: { passedEvent: "unnamed" },
			variants: { telegram: PASSED_EVENT_CONTENT },
		});
		expect(o?.provenance?.generatedBy).toBeUndefined();
		expect(model.writes).toEqual([]);
		expect(
			h.captured.find((c) => c.event === "outreach_routed")?.properties
		).toMatchObject({ passed_event: "unnamed" });
	});

	it("leaves unnamed one touching a loss or their health, even for Plus", async () => {
		await tell(TOLD_TODAY);
		await patchEvent({
			event: { date: "2026-12-17", name: "your scan results" },
		});
		vi.setSystemTime(SATURDAY);
		await lapsed();

		const o = await gentleReturn();

		expect(o).toMatchObject({
			content: PASSED_EVENT_CONTENT,
			provenance: { passedEvent: "unnamed" },
		});
		expect(model.writes).toEqual([]);
	});

	it("names it from a template in a cold start, or when the model's line asks nothing", async () => {
		await tell(TOLD_TODAY);
		vi.setSystemTime(SATURDAY);
		await lapsed(2);

		expect(await gentleReturn()).toMatchObject({
			content: {
				body: "How did your job interview go? I'm here if you want to talk.",
			},
			provenance: { generatedBy: "template_cold_start", passedEvent: "named" },
		});
		expect(model.writes).toEqual([]);

		// Past the cold start, with that ask gone, the model writes no question.
		await user.root.run(async (ctx) => {
			for (const o of await ctx.db.query("outreach").collect()) {
				await ctx.db.delete("outreach", o._id);
			}
		});
		await lapsed(5);
		model.line = "Thinking of you today.";
		expect(await gentleReturn()).toMatchObject({
			content: {
				body: "How did your job interview go? I'm here if you want to talk.",
			},
			provenance: { generatedBy: "template_fallback", passedEvent: "named" },
		});
	});

	it("asks once, and marks nothing: the mirror still asks how it went", async () => {
		await tell(TOLD_TODAY);
		vi.setSystemTime(SATURDAY);
		await lapsed();
		expect(await gentleReturn()).toMatchObject({
			provenance: { passedEvent: "named" },
		});

		// Sunday's run asks about no event.
		vi.setSystemTime(SATURDAY + DAY);
		await lapsed();
		expectGeneric(await gentleReturn());

		expect((await theEvent()).askedAfter).toBeUndefined();
		const mirror = await user.root.query(internal.memory.gate.readForTurn, {
			profileId: user.profileId,
			reader: "mirror",
		});
		expect(JSON.stringify(mirror)).toContain("one has passed");
	});

	it("never asks on the event's own day, or once three days have gone", async () => {
		await tell(TOLD_TODAY);
		vi.setSystemTime(THURSDAY + 6 * HOUR);
		await lapsed();
		expectGeneric(await gentleReturn());

		// Sunday 20th, 13:00, is its third day after; Monday 21st its fourth.
		vi.setSystemTime(SATURDAY + 2 * DAY);
		await lapsed();
		expectGeneric(await gentleReturn());
	});

	it("counts the three days in their calendar, not in UTC", async () => {
		await tell(TOLD_TODAY);
		await setTimezone("Pacific/Auckland");
		// Sunday 20th, 09:00 in Auckland: its third day after there.
		vi.setSystemTime(Date.UTC(2026, 11, 19, 20));
		await lapsed();
		expect(await gentleReturn()).toMatchObject({
			provenance: { passedEvent: "named" },
		});

		// Monday 21st, 09:00 there, still Sunday in London: its fourth day.
		await user.root.run(async (ctx) => {
			for (const o of await ctx.db.query("outreach").collect()) {
				await ctx.db.delete("outreach", o._id);
			}
		});
		vi.setSystemTime(Date.UTC(2026, 11, 20, 20));
		await lapsed();
		expectGeneric(await gentleReturn());
	});

	it("never asks about one they said how it went", async () => {
		const sessionId = await tell(TOLD_TODAY, { followUp: true });
		const card = await user.root.run((ctx) =>
			ctx.db
				.query("follow_up_cards")
				.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
				.first()
		);
		if (!card) {
			throw new Error("no follow-up started");
		}
		// Answered after it: the card is over, its answer on the event.
		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", card._id, { status: "resolved" })
		);
		const cardId = card._id;
		await patchEvent({
			askedAfter: {
				answer: "went_well",
				at: Date.now(),
				cardId,
				date: "2026-12-17",
			} as never,
		});
		vi.setSystemTime(SATURDAY);
		await lapsed();
		expectGeneric(await gentleReturn());
	});

	it("never asks about one forgotten", async () => {
		await tell(TOLD_TODAY);
		await user.t.mutation(api.memory.remember.forget, {
			itemId: (await theEvent())._id,
		});
		await cancelPending();
		vi.setSystemTime(SATURDAY);
		await lapsed();
		expectGeneric(await gentleReturn());
	});

	it("never asks about a guess, or a yearly day", async () => {
		await tell(TOLD_TODAY);
		await patchEvent({ origin: "inferred" });
		vi.setSystemTime(SATURDAY);
		await lapsed();
		expectGeneric(await gentleReturn());

		await patchEvent({
			event: {
				date: "2026-12-17",
				name: "your job interview",
				recurs: "yearly",
			},
			origin: "stated",
		});
		vi.setSystemTime(SATURDAY + HOUR);
		await lapsed();
		expectGeneric(await gentleReturn());
	});
});

describe("a gentle return and the other pushes about an event", () => {
	/** Told on Monday with a follow-up: the card anchored on the event. */
	async function anchoredCard(): Promise<Doc<"follow_up_cards">> {
		vi.setSystemTime(MONDAY);
		const sessionId = await tell(TOLD_MONDAY, { followUp: true });
		const card = await user.root.run((ctx) =>
			ctx.db
				.query("follow_up_cards")
				.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
				.first()
		);
		expect(card).toMatchObject({ anchorKind: "event", status: "pending" });
		return card as Doc<"follow_up_cards">;
	}

	const closeCard = (card: Doc<"follow_up_cards">) =>
		user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", card._id, { status: "expired" })
		);

	it("leaves it to an open follow-up that asks about it, even once moved", async () => {
		const card = await anchoredCard();
		vi.setSystemTime(SATURDAY);
		await lapsed();
		expectGeneric(await gentleReturn());

		// Moved to Wednesday (its day-after check-in on Thursday): the card
		// points at the new version, and still asks.
		vi.setSystemTime(MONDAY);
		await user.t.mutation(api.followUps.eventMove.moveEvent, {
			cardId: card._id,
			date: "2026-12-16",
		});
		await cancelPending();
		vi.setSystemTime(SATURDAY + HOUR);
		await lapsed();
		expectGeneric(await gentleReturn());

		// Once the follow-up is over, the gentle return asks.
		await closeCard(card);
		vi.setSystemTime(SATURDAY + 2 * HOUR);
		await lapsed();
		expect(await gentleReturn()).toMatchObject({
			moment: { itemId: (await theEvent())._id },
			provenance: { passedEvent: "named" },
		});
	});

	it("never asks about one moved to a day still ahead", async () => {
		const card = await anchoredCard();
		await user.t.mutation(api.followUps.eventMove.moveEvent, {
			cardId: card._id,
			date: "2026-12-22",
		});
		await cancelPending();
		await closeCard(card);
		vi.setSystemTime(SATURDAY);
		await lapsed();
		expectGeneric(await gentleReturn());
	});

	it("never asks about one its day-after event check-in asked about", async () => {
		vi.setSystemTime(MONDAY);
		await tell(TOLD_MONDAY);
		// Friday 09:00: the day-after event check-in goes.
		vi.setSystemTime(Date.UTC(2026, 11, 18, 9));
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		await cancelPending();
		expect(
			(await outreachRows()).filter((o) => o.intent === "event_check_in")
		).toContainEqual(
			expect.objectContaining({
				dedupeKey: expect.stringContaining("day_after"),
				outcome: "queued",
			})
		);

		vi.setSystemTime(SATURDAY);
		await lapsed();
		expectGeneric(await gentleReturn());
	});

	it("sends none on a day an event check-in speaks, before and after it goes", async () => {
		// Told on Monday of Saturday's event: its check-in is at 09:00.
		vi.setSystemTime(MONDAY);
		await tell({
			...TOLD_MONDAY,
			event: { date: "2026-12-19", name: "your job interview" },
			text: "They have a job interview on Saturday 19 December.",
		});
		vi.setSystemTime(Date.UTC(2026, 11, 19, 7));
		await lapsed();
		expect(await gentleReturn()).toBeNull();

		vi.setSystemTime(Date.UTC(2026, 11, 19, 9));
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		await cancelPending();
		expect(
			await user.root.run((ctx) => ctx.db.query("event_check_ins").collect())
		).not.toContainEqual(
			expect.objectContaining({ date: "2026-12-19", kind: undefined })
		);
		vi.setSystemTime(SATURDAY);
		await lapsed();
		expect(await gentleReturn()).toBeNull();
	});

	it("sends none the morning a follow-up's nudge stands in for the day-after check-in", async () => {
		const card = await anchoredCard();
		expect(card.nudgeAt).toBe(Date.UTC(2026, 11, 18, 10));
		// Friday 09:00: the day-after event check-in stands down for the nudge.
		vi.setSystemTime(Date.UTC(2026, 11, 18, 9));
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		await cancelPending();
		expect(
			(await outreachRows()).filter(
				(o) => o.intent === "event_check_in" && o.outcome === "queued"
			)
		).toEqual([]);

		vi.setSystemTime(Date.UTC(2026, 11, 18, 13));
		await lapsed();
		expect(await gentleReturn()).toBeNull();
	});

	it("sends none that day once the follow-up's nudge has gone and its card waits", async () => {
		const card = await anchoredCard();
		// Friday 09:00: the day-after event check-in stands down for the nudge.
		vi.setSystemTime(Date.UTC(2026, 11, 18, 9));
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		await cancelPending();
		// 10:00: the nudge goes, and they open the app from it.
		const at = Date.UTC(2026, 11, 18, 10);
		vi.setSystemTime(at);
		await user.root.mutation(internal.followUps.nudge.sendPlanned, {
			at,
			cardId: card._id,
		});
		await cancelPending();
		expect(
			(await outreachRows()).filter(
				(o) => o.intent === "nudge" && o.outcome === "queued"
			)
		).toHaveLength(1);
		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", card._id, { status: "ready" })
		);

		vi.setSystemTime(Date.UTC(2026, 11, 18, 13));
		await lapsed();
		expect(await gentleReturn()).toBeNull();
	});
});

describe("the other notifications", () => {
	it("a pattern nudge never asks about the event", async () => {
		await tell(TOLD_TODAY);
		vi.setSystemTime(SATURDAY);
		await lapsed();
		await user.root.action(internal.ai.generateNotification.generate, {
			emotionalProfileId: user.profileId,
			notificationType: "pattern_nudge",
			scheduledFor: SATURDAY,
			triggerReason: "Usual time",
		});
		const [o] = await outreachRows();
		expect(o).toMatchObject({ intent: "pattern_nudge" });
		expect(o.provenance?.passedEvent).toBeUndefined();
		expect(o.moment).toBeUndefined();
		expect(model.writes).toHaveLength(1);
		expect(model.writes[0].system).toContain("No questions unless");
		expect(model.writes[0].user).not.toContain("has passed");
	});
});
