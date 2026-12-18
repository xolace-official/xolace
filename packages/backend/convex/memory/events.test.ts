// @vitest-environment edge-runtime
/**
 * Upcoming events and event check-ins (#1084) through the memory module and
 * the outreach layer: a session is extracted by a model whose reply each
 * test sets, the event check-in candidates are swept at the time they fall
 * due, and what goes out is read off the outreach rows and the pushes. The
 * model and the push provider are the only stand-ins; the policy, the store,
 * the gate, the router and the delivery are real.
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
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { openMemory, rememberedItems } from "./gate";

const INTERVIEW_WORD = /interview/i;
const JOB_INTERVIEW_YESTERDAY = /job interview.*\(yesterday\)/;
const HOW_IT_WENT = /how it went/;
const ASK_HOW_IT_WENT = /ask how it went/;
const PASSED_ASK_HOW_IT_WENT =
	/has passed: .*ask how it went near the start of your reply/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
/** Whether they have Xolace Plus: the event check-ins name events only then. */
const plus = vi.hoisted(() => ({ on: false }));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));
vi.mock("../streamSetup", async (orig) => ({
	...(await orig<typeof import("../streamSetup")>()),
	addToXolaceChannel: noopJob(),
}));

/** The forget workflow never runs here. */
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_test" as never;
		cancel = async () => undefined;
	}
	return { ...real, WorkflowManager };
});

const pushes = vi.hoisted(() => [] as { notification: { body: string } }[]);
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: (
		_ctx: unknown,
		args: { notification: { body: string } }
	) => {
		pushes.push(args);
		return Promise.resolve(1);
	},
}));

/** What the extraction model "returns", and every prompt it was sent. */
const model = vi.hoisted(() => ({
	calls: [] as { system: string; user: string }[],
	reply: '{"items":[]}',
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { system: string; messages: { content: string }[] }) => {
				model.calls.push({
					system: args.system,
					user: args.messages[0]?.content ?? "",
				});
				return Promise.resolve({
					content: [{ text: model.reply, type: "text" }],
					id: `msg_${model.calls.length}`,
					usage: { input_tokens: 1200, output_tokens: 300 },
				});
			},
		},
	}),
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const replyWith = (items: Record<string, unknown>[]) => {
	model.reply = JSON.stringify({ items });
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Monday 14 December 2026, noon in London. */
const MONDAY = Date.UTC(2026, 11, 14, 12);
/** Thursday 17 December 2026, nine in the morning in London. */
const THURSDAY_9AM = Date.UTC(2026, 11, 17, 9);

const VENT = "My interview is Thursday and I'm a mess about it.";
const HOW_DID_IT_GO =
	"Yesterday was the day you mentioned. How did it go? I'm here if you want to talk.";
const INTERVIEW = {
	event: { date: "2026-12-17" },
	importance: "high",
	origin: "stated",
	quote: "My interview is Thursday",
	session: 1,
	text: "They have a job interview on Thursday 17 December.",
	type: "upcoming_event",
};

/** The interview, with the name extraction gives it for the pushes. */
const NAMED_INTERVIEW = {
	...INTERVIEW,
	event: { date: "2026-12-17", name: "your job interview" },
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(MONDAY);
	store.clear();
	pushes.length = 0;
	plus.on = false;
	model.calls = [];
	model.reply = '{"items":[]}';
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
	await setNotifications({
		enabled: true,
		gentleReturn: true,
		timezone: "Europe/London",
	});
});

afterEach(() => {
	vi.useRealTimers();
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

const drain = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

/**
 * Cancel what a seeded session scheduled for itself (achievements, days
 * out), timers too: draining would run it, and move the clock past the
 * event.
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

/** A finished session, told now, its items extracted from the set reply. */
async function told(
	rawInput: string,
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: Date.now(),
		mirrorText: "That sounds like a lot.",
		rawInput,
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		riskFlag: session.safeguardLevel === "crisis",
	});
	await cancelPending();
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await drain();
	return sessionId;
}

const remembered = () =>
	user.root.run(async (ctx) =>
		rememberedItems(
			ctx,
			(await openMemory(ctx, user.profileId, "memoryProfileWriter", Date.now()))
				.access,
			Date.now()
		)
	);

async function eventItem(): Promise<Id<"memory_items">> {
	const item = (await remembered()).find((i) => i.type === "upcoming_event");
	if (!item) {
		throw new Error("no upcoming event kept");
	}
	return item.id;
}

/** They say something in a Talk now, at line `seq`. */
const speak = (sessionId: Id<"sessions">, seq: number) =>
	user.root.run((ctx) =>
		ctx.db.insert("talk_turns", {
			role: "person",
			seq,
			sessionId,
			text: "It went well.",
		})
	);

/** Sweep the check-ins due at `at`, and let what they send go. */
async function sweepAt(at: number) {
	vi.setSystemTime(at);
	await user.root.mutation(internal.memory.checkIns.sweep, {});
	await drain();
}

const checkIns = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("outreach").collect()).filter(
			(o) => o.intent === "event_check_in"
		)
	);

const candidates = () =>
	user.root.run((ctx) => ctx.db.query("event_check_ins").collect());

const turnMemory = (reader: "mirror" | "talk" | "dailyQuote") =>
	user.root.run(async (ctx) =>
		openMemory(ctx, user.profileId, reader, Date.now())
	);

describe("an upcoming event (#1084)", () => {
	it("is kept from a stated, dated event, with its date", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		const items = await user.root.run((ctx) =>
			ctx.db.query("memory_items").collect()
		);
		expect(items).toEqual([
			expect.objectContaining({
				event: { date: "2026-12-17" },
				expiresAt: Date.UTC(2026, 11, 21),
				type: "upcoming_event",
			}),
		]);
		expect(model.calls[0]?.user).toContain("Monday 14 December 2026");
	});

	it("may still come from an elevated Talk", async () => {
		replyWith([INTERVIEW]);
		await told(VENT, { entryType: "talk", safeguardLevel: "elevated" });
		expect(await remembered()).toEqual([
			expect.objectContaining({ type: "upcoming_event" }),
		]);
	});

	it("stays, without their words, once its Talk is judged elevated", async () => {
		replyWith([INTERVIEW]);
		const talk = await told(VENT, { entryType: "talk" });
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", talk, { safeguardLevel: "elevated" })
		);

		const [event] = await remembered();
		expect(event).toMatchObject({ type: "upcoming_event" });
		expect(event?.quote).toBeUndefined();
		// Its check-in still goes, not stood down as `memory_gone`.
		await sweepAt(THURSDAY_9AM);
		expect(pushes).toHaveLength(1);
	});

	it("dates a reopened Talk's new words from the day they were said", async () => {
		vi.setSystemTime(MONDAY - 7 * DAY);
		const sessionId = await seedSession(user.root, user.profileId, {
			createdAt: Date.now(),
			entryType: "talk",
			mirrorText: "That sounds like a lot.",
			rawInput: "Work has been a lot.",
			state: "completed",
		});
		vi.setSystemTime(MONDAY);
		await user.root.run(async (ctx) => {
			await ctx.db.insert("talk_turns", {
				role: "person",
				seq: 0,
				sessionId,
				text: VENT,
			});
		});
		await seedMetadata(user.root, sessionId, user.profileId, {
			riskFlag: false,
		});
		await cancelPending();
		replyWith([INTERVIEW]);
		await user.root.mutation(internal.memory.items.enqueueExtraction, {
			sessionId,
		});
		await drain();
		expect(model.calls[0]?.user).toContain("Monday 14 December 2026");
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2026-12-17", dueAt: THURSDAY_9AM }),
			expect.objectContaining({ date: "2026-12-17", kind: "day_after" }),
		]);
	});

	it("dates each day of a Talk across midnight from its own words", async () => {
		const at = (ms: number) => vi.setSystemTime(ms);
		at(Date.UTC(2026, 11, 14, 23));
		const sessionId = await seedSession(user.root, user.profileId, {
			createdAt: Date.now(),
			entryType: "talk",
			mirrorText: "That sounds like a lot.",
			rawInput: "My interview is tomorrow and I'm a mess.",
			state: "completed",
		});
		const turn = (seq: number, role: "person" | "companion", text: string) =>
			user.root.run(async (ctx) => {
				await ctx.db.insert("talk_turns", { role, seq, sessionId, text });
			});
		// Monday, half eleven at night in London.
		at(Date.UTC(2026, 11, 14, 23, 30));
		await turn(0, "person", "My interview is tomorrow and I'm a mess.");
		await turn(1, "companion", "That's a lot to carry tonight.");
		// Tuesday, twenty past midnight.
		at(Date.UTC(2026, 11, 15, 0, 20));
		await turn(2, "person", "Still awake, still nervous.");
		at(Date.UTC(2026, 11, 15, 1));
		await seedMetadata(user.root, sessionId, user.profileId, {
			riskFlag: false,
		});
		await cancelPending();
		// The interview is the day after Monday's words: Tuesday the 15th.
		replyWith([
			{
				...INTERVIEW,
				event: { date: "2026-12-15" },
				quote: "My interview is tomorrow",
				text: "They have a job interview on Tuesday 15 December.",
			},
		]);
		await user.root.mutation(internal.memory.items.enqueueExtraction, {
			sessionId,
		});
		await drain();

		const tomorrow = model.calls.find((c) => c.user.includes("tomorrow"));
		expect(tomorrow?.user).toContain("Monday 14 December 2026");
		expect(tomorrow?.user).not.toContain("Still awake");
		expect(
			model.calls.find((c) => c.user.includes("Still awake"))?.user
		).toContain("Tuesday 15 December 2026");
		// Told on Monday, so its morning still gets a check-in.
		expect(await candidates()).toEqual([
			expect.objectContaining({
				date: "2026-12-15",
				dueAt: Date.UTC(2026, 11, 15, 9),
			}),
			expect.objectContaining({ date: "2026-12-15", kind: "day_after" }),
		]);
	});

	it("is a new version, not a sighting, when the same event moves day", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		replyWith([
			{
				...INTERVIEW,
				event: { date: "2026-12-18" },
				quote: "the interview moved to Friday",
				same_as: "i1",
			},
		]);
		await told("Ugh, the interview moved to Friday.");
		expect(await remembered()).toEqual([
			expect.objectContaining({ event: { date: "2026-12-18" }, version: 2 }),
		]);
		expect(await candidates()).toEqual(
			expect.arrayContaining([expect.objectContaining({ date: "2026-12-18" })])
		);
	});

	it("keeps recurring after a forget they undid over its day", async () => {
		replyWith([
			{
				...INTERVIEW,
				event: { date: "2019-12-20", yearly: true },
				quote: "a year since dad died",
				text: "Their dad died on 20 December; the day comes round each year.",
			},
		]);
		await told("It's a year since dad died, December 20th. It still hurts.");
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: await eventItem(),
		});
		await sweepAt(Date.UTC(2026, 11, 20, 9));
		expect(await checkIns()).toEqual([]);
		await user.t.mutation(api.memory.remember.undoForget, { forgetId });
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2027-12-20" }),
		]);
	});

	it("leaves every reader three days after its date", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		vi.setSystemTime(Date.UTC(2026, 11, 20, 23));
		expect(await remembered()).toHaveLength(1);
		vi.setSystemTime(Date.UTC(2026, 11, 21, 1));
		expect(await remembered()).toEqual([]);
	});

	it("recurs every year when they said it does, and never expires", async () => {
		replyWith([
			{
				...INTERVIEW,
				event: { date: "2019-12-20", yearly: true },
				quote: "a year since dad died",
				text: "Their dad died on 20 December; the day comes round each year.",
			},
		]);
		await told("It's a year since dad died, December 20th. It still hurts.");
		await sweepAt(Date.UTC(2026, 11, 20, 9));
		expect(await checkIns()).toHaveLength(1);
		expect(await candidates()).toEqual([
			expect.objectContaining({
				date: "2027-12-20",
				dueAt: Date.UTC(2027, 11, 20, 9),
			}),
		]);
		vi.setSystemTime(Date.UTC(2027, 5, 1));
		expect(await remembered()).toHaveLength(1);
	});
	it("plans no next for a version a newer one replaced, until it is given back", async () => {
		const DAD = {
			...INTERVIEW,
			event: { date: "2019-12-20", yearly: true },
			quote: "a year since dad died",
			text: "Their dad died on 20 December; the day comes round each year.",
		};
		replyWith([DAD]);
		await told("It's a year since dad died, December 20th. It still hurts.");
		const first = await eventItem();
		replyWith([
			{
				...DAD,
				quote: "seven years since dad died",
				text: "Their dad died on 20 December 2019; the day comes round each year.",
				updates: "i1",
			},
		]);
		const later = await told("Seven years since dad died this December 20th.");
		const second = await eventItem();
		expect(second).not.toBe(first);

		await sweepAt(Date.UTC(2026, 11, 20, 9));
		expect(await checkIns()).toHaveLength(1);
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2027-12-20", itemId: second }),
		]);

		const { purgeSessions } = await import("../lib/sessionCascade");
		await user.root.run(async (ctx) => {
			const session = await ctx.db.get("sessions", later);
			if (session) {
				await purgeSessions(ctx, user.profileId, [session]);
			}
		});
		expect(await eventItem()).toBe(first);
		// Planned from the day its own words were said, so today's is still
		// its day; the chain's check-in already went, and none goes twice.
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2026-12-20", itemId: first }),
		]);
		await sweepAt(Date.UTC(2026, 11, 20, 10));
		expect(await checkIns()).toHaveLength(1);
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2027-12-20", itemId: first }),
		]);
	});
});

describe("an event check-in (#1084)", () => {
	it("goes on the morning of the day, through the router", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM - HOUR);
		expect(await checkIns()).toEqual([]);

		await sweepAt(THURSDAY_9AM);
		expect(await checkIns()).toEqual([
			expect.objectContaining({ outcome: "queued" }),
		]);
		expect(pushes).toHaveLength(1);
		// Lock-screen safe: what the event was never leaves the app.
		expect(pushes[0]?.notification.body).not.toMatch(INTERVIEW_WORD);
		// The morning after's is still to come.
		expect(await candidates()).toEqual([
			expect.objectContaining({ kind: "day_after" }),
		]);
	});

	it("names the event, for someone with Plus", async () => {
		plus.on = true;
		replyWith([NAMED_INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		expect(pushes[0]?.notification.body).toBe(
			"Today's your job interview. I'm thinking of you, and I'm here if you want to talk."
		);
	});

	it("goes to someone away for a month, as a gentle return would not", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, {
				lastSessionAt: THURSDAY_9AM - 31 * DAY,
			})
		);
		await sweepAt(THURSDAY_9AM);
		expect(await checkIns()).toEqual([
			expect.objectContaining({ outcome: "queued" }),
		]);
	});

	it("is not made for an event told on its own day", async () => {
		replyWith([{ ...INTERVIEW, event: { date: "2026-12-14" } }]);
		await told("My interview is today and I'm a mess.");
		expect(await candidates()).toEqual([]);
	});

	it("is never sent once they forget the event", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await user.t.mutation(api.memory.remember.forget, {
			itemId: await eventItem(),
		});
		await sweepAt(THURSDAY_9AM);
		expect(await checkIns()).toEqual([]);
		expect(pushes).toEqual([]);
	});

	it("waiting out a quiet window, stands down when they forget the event", async () => {
		await setNotifications({
			quietWindow: { dontReachAfter: 21, dontReachBefore: 11 },
		});
		replyWith([INTERVIEW]);
		await told(VENT);
		const itemId = await eventItem();
		vi.setSystemTime(THURSDAY_9AM);
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		const [queued] = await checkIns();
		expect(queued?.sendAt).toBe(Date.UTC(2026, 11, 17, 11));

		await user.t.mutation(api.memory.remember.forget, { itemId });
		await drain();
		expect(pushes).toEqual([]);
		const deliveries = await user.root.run((ctx) =>
			ctx.db.query("outreach_deliveries").collect()
		);
		expect(deliveries).toEqual([
			expect.objectContaining({ status: "canceled" }),
		]);
		expect(
			await user.root.run((ctx) => ctx.db.get("outreach", queued?._id as never))
		).toMatchObject({ suppressedReason: "memory_gone" });
	});

	it("never goes the day after its event, when their hours kept it from its day", async () => {
		// Quiet from 08:00 until 07:00 the next morning.
		await setNotifications({
			quietWindow: { dontReachAfter: 8, dontReachBefore: 7 },
		});
		replyWith([INTERVIEW]);
		await told(VENT);
		vi.setSystemTime(THURSDAY_9AM);
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		const [queued] = await checkIns();
		expect(queued?.sendAt).toBe(Date.UTC(2026, 11, 18, 7));
		// The last moment of Thursday, where they are.
		expect(queued?.moment).toMatchObject({
			until: Date.UTC(2026, 11, 18) - 1,
		});

		await drain();
		expect(pushes).toEqual([]);
		expect(
			await user.root.run((ctx) => ctx.db.get("outreach", queued?._id as never))
		).toMatchObject({
			outcome: "suppressed",
			suppressedReason: "moment_passed",
		});
	});

	it("queued before it carried its day's end, still goes as it would have", async () => {
		await setNotifications({
			quietWindow: { dontReachAfter: 8, dontReachBefore: 7 },
		});
		replyWith([INTERVIEW]);
		await told(VENT);
		const itemId = await eventItem();
		vi.setSystemTime(THURSDAY_9AM);
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		const [queued] = await checkIns();
		await user.root.run((ctx) =>
			ctx.db.patch("outreach", queued?._id as never, {
				moment: { itemId, kind: "memory_item" },
			})
		);

		await drain();
		expect(pushes).toHaveLength(1);
	});

	it("is never sent for an event from a session later found to be a crisis", async () => {
		replyWith([INTERVIEW]);
		const sessionId = await told(VENT);
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, { safeguardLevel: "crisis" })
		);
		await sweepAt(THURSDAY_9AM);
		expect(await checkIns()).toEqual([]);
	});

	it("goes nowhere, and leaves nothing waiting, once personal memory is off", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await user.root.run(async (ctx) => {
			const p = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (p) {
				await ctx.db.patch("preferences", p._id, {
					personalMemoryEnabled: false,
				});
			}
		});
		await sweepAt(THURSDAY_9AM);
		expect(await checkIns()).toEqual([]);

		replyWith([INTERVIEW]);
		await user.root.run(async (ctx) => {
			await ctx.db.insert("event_check_ins", {
				date: "2026-12-24",
				dueAt: Date.UTC(2026, 11, 24, 9),
				emotionalProfileId: user.profileId,
				itemId: (await ctx.db.query("memory_items").first())?._id as never,
			});
		});
		await user.root.mutation(internal.memory.items.dropItemsForMemoryOff, {
			emotionalProfileId: user.profileId,
		});
		expect(await candidates()).toEqual([]);
	});

	it("goes with the session that told the event", async () => {
		replyWith([INTERVIEW]);
		const sessionId = await told(VENT);
		const { purgeSessions } = await import("../lib/sessionCascade");
		await user.root.run(async (ctx) => {
			const session = await ctx.db.get("sessions", sessionId);
			if (session) {
				await purgeSessions(ctx, user.profileId, [session]);
			}
		});
		expect(await candidates()).toEqual([]);
	});

	it("goes with the event when a forget is purged", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: await eventItem(),
		});
		await user.root.mutation(internal.memory.forget.purgeForgotten, {
			forgetId,
		});
		expect(await candidates()).toEqual([]);
	});

	it("moves with the event to its new day", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		replyWith([
			{
				...INTERVIEW,
				event: { date: "2026-12-18" },
				quote: "the interview moved to Friday",
				text: "They have a job interview on Friday 18 December.",
				updates: "i1",
			},
		]);
		await told("Ugh, the interview moved to Friday.");
		await sweepAt(THURSDAY_9AM);
		expect(await checkIns()).toEqual([]);
		await sweepAt(THURSDAY_9AM + DAY);
		expect(await checkIns()).toHaveLength(1);
	});

	it("is not sent late for a day already gone", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM + DAY);
		// Only the morning after's goes: "today's the day" is never late.
		expect((await checkIns()).map((o) => o.content.body)).toEqual([
			HOW_DID_IT_GO,
		]);
		expect(await candidates()).toEqual([]);
	});
});

describe("a day-after event check-in", () => {
	it("goes the morning after the event, asking how it went by name with Plus", async () => {
		plus.on = true;
		replyWith([NAMED_INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		await sweepAt(THURSDAY_9AM + DAY - HOUR);
		expect(pushes).toHaveLength(1);

		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes).toHaveLength(2);
		expect(pushes[1]?.notification.body).toBe(
			"How did your job interview go yesterday? I'm here if you want to talk."
		);
		expect(await candidates()).toEqual([]);
	});

	it("never names a loss, a breakup or their health, on either morning", async () => {
		plus.on = true;
		for (const [name, text] of [
			["your divorce hearing", "They have their divorce hearing on Thursday."],
			["your appointment", "They see a psychiatrist on Thursday."],
			["your surgery", "They have surgery on Thursday."],
		]) {
			replyWith([
				{ ...NAMED_INTERVIEW, event: { ...NAMED_INTERVIEW.event, name }, text },
			]);
			await told(VENT);
		}
		await sweepAt(THURSDAY_9AM);
		await sweepAt(THURSDAY_9AM + DAY);
		const bodies = (await checkIns()).map((o) => o.content.body);
		expect(bodies).toHaveLength(6);
		expect(new Set(bodies)).toEqual(
			new Set([
				"Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
				HOW_DID_IT_GO,
			])
		);
	});

	it("keeps the name off Telegram, whose history outlives the lock screen", async () => {
		plus.on = true;
		replyWith([NAMED_INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		await sweepAt(THURSDAY_9AM + DAY);
		expect((await checkIns()).map((o) => o.variants?.telegram?.body)).toEqual([
			"Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
			HOW_DID_IT_GO,
		]);
	});

	it("names nothing for someone without Plus, on either morning", async () => {
		replyWith([NAMED_INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes.map((p) => p.notification.body)).toEqual([
			"Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
			HOW_DID_IT_GO,
		]);
	});

	it("keeps no event whose name holds an identifier", async () => {
		replyWith([
			{
				...NAMED_INTERVIEW,
				event: {
					...NAMED_INTERVIEW.event,
					name: "your interview, ref 12345678",
				},
			},
		]);
		await told(VENT);
		expect(await remembered()).toEqual([]);
	});

	it("asks without a name for an event kept before names", async () => {
		plus.on = true;
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes[1]?.notification.body).toBe(HOW_DID_IT_GO);
	});

	it("is not sent once they talked to Xolace since the event's day began", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		// Thursday evening, after the interview: the Talk asks how it went.
		vi.setSystemTime(THURSDAY_9AM + 10 * HOUR);
		replyWith([]);
		await told("Just got home.", { entryType: "talk" });

		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes).toHaveLength(1);
		expect(await candidates()).toEqual([]);
	});

	it("still goes when they only opened a session, or left one empty, before saying anything", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		for (const state of ["initiated", "abandoned"] as const) {
			await seedSession(user.root, user.profileId, {
				createdAt: THURSDAY_9AM + 10 * HOUR,
				state,
			});
		}

		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes).toHaveLength(2);
	});

	it("is not sent once they speak in a Talk still going", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		vi.setSystemTime(THURSDAY_9AM + 10 * HOUR);
		await speak(
			await seedSession(user.root, user.profileId, {
				createdAt: Date.now(),
				entryType: "talk",
				state: "initiated",
			}),
			0
		);

		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes).toHaveLength(1);
	});

	it("is not sent once they reopen an earlier Talk and speak", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		const earlier = await seedSession(user.root, user.profileId, {
			createdAt: Date.now(),
			entryType: "talk",
			rawInput: "I'm nervous about Thursday.",
			state: "mirror_delivered",
		});
		// Fifty newer sessions, all before its day: the Talk is not among them.
		for (let i = 1; i <= 50; i++) {
			await seedSession(user.root, user.profileId, {
				createdAt: Date.now() + i,
				state: "initiated",
				updatedAt: Date.now() + i,
			});
		}
		await sweepAt(THURSDAY_9AM);
		// Thursday evening: "Say more" on the Talk from before the event.
		vi.setSystemTime(THURSDAY_9AM + 10 * HOUR);
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", earlier, {
				state: "initiated",
				talkFromSeq: 2,
				updatedAt: Date.now(),
			})
		);
		await speak(earlier, 2);

		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes).toHaveLength(1);
	});

	it("waiting out a quiet window, stands down when they come back first", async () => {
		await setNotifications({
			quietWindow: { dontReachAfter: 21, dontReachBefore: 11 },
		});
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		expect(pushes).toHaveLength(1);

		vi.setSystemTime(THURSDAY_9AM + DAY);
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		const queued = (await checkIns()).find(
			(o) => o.content.body === HOW_DID_IT_GO
		);
		expect(queued?.sendAt).toBe(Date.UTC(2026, 11, 18, 11));

		vi.setSystemTime(THURSDAY_9AM + DAY + HOUR);
		await seedSession(user.root, user.profileId, {
			createdAt: Date.now(),
			rawInput: "It went better than I thought.",
			state: "completed",
		});
		await drain();
		expect(pushes).toHaveLength(1);
		expect(
			await user.root.run((ctx) => ctx.db.get("outreach", queued?._id as never))
		).toMatchObject({ outcome: "suppressed", suppressedReason: "came_back" });
	});

	it("is never sent once they forget the event", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		await user.t.mutation(api.memory.remember.forget, {
			itemId: await eventItem(),
		});
		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes).toHaveLength(1);
	});

	it("goes nowhere once personal memory is off", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await sweepAt(THURSDAY_9AM);
		await user.root.run(async (ctx) => {
			const p = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (p) {
				await ctx.db.patch("preferences", p._id, {
					personalMemoryEnabled: false,
				});
			}
		});
		await sweepAt(THURSDAY_9AM + DAY);
		expect(pushes).toHaveLength(1);
	});

	it("never goes two days after, when their hours kept it from its day", async () => {
		// Quiet from 08:00 until 07:00 the next morning.
		await setNotifications({
			quietWindow: { dontReachAfter: 8, dontReachBefore: 7 },
		});
		replyWith([INTERVIEW]);
		await told(VENT);
		vi.setSystemTime(THURSDAY_9AM + DAY);
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		const [queued] = await checkIns();
		expect(queued?.content.body).toBe(HOW_DID_IT_GO);
		expect(queued?.sendAt).toBe(Date.UTC(2026, 11, 19, 7));

		await drain();
		expect(pushes).toEqual([]);
		expect(
			await user.root.run((ctx) => ctx.db.get("outreach", queued?._id as never))
		).toMatchObject({ suppressedReason: "moment_passed" });
	});

	it("is not made for a yearly event", async () => {
		replyWith([
			{
				...INTERVIEW,
				event: { date: "2019-12-17", yearly: true },
				quote: "dad's birthday",
				text: "Their dad's birthday is 17 December; it comes round each year.",
			},
		]);
		await told("Thursday is dad's birthday.");
		expect(await candidates()).toEqual([
			expect.not.objectContaining({ kind: "day_after" }),
		]);
	});

	it("shares the day's bucket, and gives way to another event on its day", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		// Planned before Friday's: a hundred of their rows due long after, and
		// a hundred more day-after ones due with it.
		const interview = await eventItem();
		await user.root.run(async (ctx) => {
			for (let i = 0; i < 100; i++) {
				for (const dueAt of [
					THURSDAY_9AM + 200 * DAY + i,
					THURSDAY_9AM + DAY,
				]) {
					await ctx.db.insert("event_check_ins", {
						date: "2026-12-17",
						dueAt,
						emotionalProfileId: user.profileId,
						itemId: interview,
						kind: "day_after",
					});
				}
			}
		});
		replyWith([
			{
				...INTERVIEW,
				event: { date: "2026-12-18" },
				quote: "my exam is Friday",
				text: "They have an exam on Friday 18 December.",
			},
		]);
		await told("And my exam is Friday.");
		await sweepAt(THURSDAY_9AM);
		expect(pushes).toHaveLength(1);

		// Enough stale rows due first that Thursday's day-after ends one batch
		// and Friday's day-of starts the next.
		await user.root.run(async (ctx) => {
			const itemId = await ctx.db
				.query("event_check_ins")
				.withIndex("by_emotionalProfileId", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.first();
			for (let i = 0; i < 99; i++) {
				await ctx.db.insert("event_check_ins", {
					date: "2026-11-01",
					dueAt: THURSDAY_9AM - 20 * DAY + i,
					emotionalProfileId: user.profileId,
					itemId: itemId?.itemId as Id<"memory_items">,
					kind: "day_after",
				});
			}
		});
		await sweepAt(THURSDAY_9AM + DAY);
		// One a day: Friday's "today's the day", not Thursday's "how did it go".
		expect(pushes.map((p) => p.notification.body)).toEqual([
			"Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
			"Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
		]);
	});
});

describe("the mirror and Talk (#1084)", () => {
	it("hear of an upcoming event, and may ask how it went", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		for (const reader of ["mirror", "talk"] as const) {
			expect((await turnMemory(reader)).profile).toContain(
				"They have a job interview on Thursday 17 December. (in 3 days, Thursday 17 December)"
			);
		}
		vi.setSystemTime(Date.UTC(2026, 11, 18, 12));
		expect((await turnMemory("mirror")).profile).toMatch(
			JOB_INTERVIEW_YESTERDAY
		);
		expect((await turnMemory("mirror")).profile).toMatch(HOW_IT_WENT);
	});

	it("are told to ask how it went once it has passed, not before", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		const before = (await turnMemory("talk")).profile ?? "";
		expect(before).toContain("job interview");
		expect(before).not.toMatch(ASK_HOW_IT_WENT);
		vi.setSystemTime(Date.UTC(2026, 11, 18, 12));
		for (const reader of ["mirror", "talk"] as const) {
			expect((await turnMemory(reader)).profile).toMatch(
				PASSED_ASK_HOW_IT_WENT
			);
		}
	});

	it("are the only readers told of it", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		expect((await turnMemory("dailyQuote")).profile ?? "").not.toContain(
			"job interview"
		);
	});

	it("hear nothing of an event they forgot", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		await user.t.mutation(api.memory.remember.forget, {
			itemId: await eventItem(),
		});
		expect((await turnMemory("mirror")).profile ?? "").not.toContain(
			"job interview"
		);
	});
});
