// @vitest-environment edge-runtime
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

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
const plus = vi.hoisted(() => ({ on: false }));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));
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
const MONDAY = Date.UTC(2026, 11, 14, 12);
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
	it("stays, without their words, once its Talk is judged elevated", async () => {
		replyWith([INTERVIEW]);
		const talk = await told(VENT, { entryType: "talk" });
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", talk, { safeguardLevel: "elevated" })
		);

		const [event] = await remembered();
		expect(event).toMatchObject({ type: "upcoming_event" });
		expect(event?.quote).toBeUndefined();
		await sweepAt(THURSDAY_9AM);
		expect(pushes).toHaveLength(1);
	});

	it("leaves every reader three days after its date", async () => {
		replyWith([INTERVIEW]);
		await told(VENT);
		vi.setSystemTime(Date.UTC(2026, 11, 20, 23));
		expect(await remembered()).toHaveLength(1);
		vi.setSystemTime(Date.UTC(2026, 11, 21, 1));
		expect(await remembered()).toEqual([]);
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
		// The day's card expires at midnight, and draining ran it: back to the morning.
		vi.setSystemTime(Date.UTC(2026, 11, 20, 9));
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
		expect(pushes[0]?.notification.body).not.toMatch(INTERVIEW_WORD);
		expect(await candidates()).toEqual([
			expect.objectContaining({ kind: "day_after" }),
		]);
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
});

describe("a day-after event check-in", () => {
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
			// Asks nothing: the check-in's question shows under it (#1249).
			"Yesterday was the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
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
});

describe("the mirror and Talk (#1084)", () => {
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
