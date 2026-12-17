// @vitest-environment edge-runtime
/**
 * Anticipated moments (#1087) through the memory module and the outreach
 * layer: sessions on different days are extracted by a model whose reply each
 * test sets, the check-in candidates are swept when they fall due, and what
 * goes out is read off the outreach rows and the pushes. The model and the
 * push provider are the only stand-ins; the policy, the store, the gate, the
 * router and the delivery are real.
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
import { momentEventCheckInContent } from "./momentPolicy";

const WORK_DETAIL = /manager|dread|work/i;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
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
/** Sunday 29 November 2026, seven in the evening in London (UTC in winter). */
const FIRST_SUNDAY = Date.UTC(2026, 10, 29, 19);
const sunday = (n: number) => FIRST_SUNDAY + n * 7 * DAY;
/** Sunday 20 December 2026, six in the evening in London. */
const CHECK_IN_AT = Date.UTC(2026, 11, 20, 18);

const VENT =
	"Sunday night again and the Monday dread with my manager is back. Couldn't sleep.";
const SUNDAYS = {
	importance: "medium",
	moment: { every: "week", on: 0, part: "evening" },
	origin: "inferred",
	quote: "the Monday dread with my manager",
	session: 1,
	text: "Sunday evenings tend to weigh on them, with the Monday dread at work.",
	type: "anticipated_moment",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(FIRST_SUNDAY);
	store.clear();
	pushes.length = 0;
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

/** Cancel what a seeded session scheduled for itself, keeping the test's time. */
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

/** A finished session told at `at`, its items extracted from the set reply. */
async function toldAt(
	at: number,
	rawInput = VENT,
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	vi.setSystemTime(at);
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

/** Sundays seen: the moment told on each of `weeks` Sundays from the first. */
async function seenOnSundays(weeks: number[]) {
	replyWith([SUNDAYS]);
	for (const n of weeks) {
		await toldAt(sunday(n));
	}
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

const moments = async () =>
	(await remembered()).filter((i) => i.type === "anticipated_moment");

const storedMoment = async () => {
	const [item] = await user.root.run((ctx) =>
		ctx.db
			.query("memory_items")
			.filter((q) => q.eq(q.field("type"), "anticipated_moment"))
			.collect()
	);
	if (!item) {
		throw new Error("no anticipated moment stored");
	}
	return item;
};

const candidates = () =>
	user.root.run((ctx) => ctx.db.query("event_check_ins").collect());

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

const turnMemory = (reader: "mirror" | "talk" | "dailyQuote") =>
	user.root.run(async (ctx) =>
		openMemory(ctx, user.profileId, reader, Date.now())
	);

/** A tool they said helped, kept by hand: no session, so no model call. */
const keepTool = (text: string, whenToUse: string, importance = 0.6) =>
	user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			sightings: 1,
			source: { kind: "user" },
			status: "suggested",
			text,
			tool: { steps: [], whenToUse },
			type: "tool",
			version: 1,
		})
	);

describe("an anticipated moment (#1087)", () => {
	it("needs a third day: seen on two, no reader holds it and nothing is planned", async () => {
		await seenOnSundays([0, 1]);
		expect(await moments()).toEqual([]);
		expect(await candidates()).toEqual([]);
		expect((await storedMoment()).sightings).toBe(2);
	});

	it("becomes a moment on its third day, as a guess, with its check-in planned", async () => {
		await seenOnSundays([0, 1, 2]);
		expect(await moments()).toEqual([
			expect.objectContaining({
				moment: { every: "week", on: 0, part: "evening" },
				origin: "inferred",
				sightings: 3,
				told: false,
			}),
		]);
		// Sunday 13 December's evening has gone: the next Sunday's.
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2026-12-20", dueAt: CHECK_IN_AT }),
		]);
	});

	it("counts a week once, however often Sunday comes up in it", async () => {
		replyWith([SUNDAYS]);
		await toldAt(sunday(0));
		await toldAt(sunday(0) + HOUR);
		// Sunday's dread again on Monday, Tuesday and Wednesday: one week.
		await toldAt(sunday(0) + 2 * DAY);
		await toldAt(sunday(0) + 3 * DAY);
		await toldAt(sunday(1));
		expect(await moments()).toEqual([]);
		expect((await storedMoment()).sightings).toBe(2);
	});

	it("is the same moment however the model words it again", async () => {
		replyWith([SUNDAYS]);
		await toldAt(sunday(0));
		replyWith([{ ...SUNDAYS, text: "Sunday nights are heavy for them." }]);
		await toldAt(sunday(1));
		await toldAt(sunday(2));
		expect(await moments()).toEqual([
			expect.objectContaining({ sightings: 3, version: 1 }),
		]);
	});

	it("is never kept from a sensitive date, however often it comes up", async () => {
		replyWith([
			{
				...SUNDAYS,
				quote: undefined,
				text: "Sundays bring back the breakup with their ex.",
			},
		]);
		for (const n of [0, 1, 2]) {
			await toldAt(sunday(n), "My ex left on a Sunday. Sundays are awful.");
		}
		expect(
			await user.root.run((ctx) => ctx.db.query("memory_items").collect())
		).toEqual([]);
		expect(await candidates()).toEqual([]);
	});

	it("is never learnt from a crisis session", async () => {
		replyWith([SUNDAYS]);
		for (const n of [0, 1, 2]) {
			await toldAt(sunday(n), VENT, { safeguardLevel: "crisis" });
		}
		expect(model.calls).toEqual([]);
		expect(await candidates()).toEqual([]);
	});
});

describe("an anticipated moment's check-in (#1087)", () => {
	it("goes at its hour as an event check-in that says when, never what", async () => {
		await seenOnSundays([0, 1, 2]);
		await sweepAt(CHECK_IN_AT);
		const [checkIn] = await checkIns();
		const content = momentEventCheckInContent({
			every: "week",
			on: 0,
			part: "evening",
		});
		expect(checkIn).toEqual(
			expect.objectContaining({
				content,
				moment: {
					itemId: (await storedMoment())._id,
					kind: "memory_item",
					// Said near its hour or not at all: three hours on.
					until: CHECK_IN_AT + 3 * HOUR,
				},
			})
		);
		expect(pushes.map((p) => p.notification.body)).toEqual([content.body]);
		expect(content.body).not.toMatch(WORK_DETAIL);
	});

	it("never goes the morning after, when their hours kept it from its evening", async () => {
		await seenOnSundays([0, 1, 2]);
		// Their hours changed since it was planned: 18:00 is now quiet.
		await setNotifications({
			quietWindow: { dontReachAfter: 17, dontReachBefore: 9 },
		});
		vi.setSystemTime(CHECK_IN_AT);
		await user.root.mutation(internal.memory.checkIns.sweep, {});
		const [queued] = await checkIns();
		expect(queued?.sendAt).toBe(Date.UTC(2026, 11, 21, 9));

		await drain();
		expect(pushes).toEqual([]);
		expect(
			await user.root.run((ctx) => ctx.db.get("outreach", queued?._id as never))
		).toMatchObject({
			outcome: "suppressed",
			suppressedReason: "moment_passed",
		});
	});

	it("comes again a fortnight on, while it keeps coming up", async () => {
		await seenOnSundays([0, 1, 2]);
		await sweepAt(CHECK_IN_AT);
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2027-01-03" }),
		]);
	});

	it("stops once it hasn't come up for six weeks", async () => {
		await seenOnSundays([0, 1, 2]);
		await sweepAt(CHECK_IN_AT);
		await sweepAt(Date.UTC(2027, 0, 3, 18));
		await sweepAt(Date.UTC(2027, 0, 17, 18));
		// Last seen 13 December: 31 January is seven weeks on.
		expect(await candidates()).toEqual([]);
		expect(await checkIns()).toHaveLength(3);
	});

	it("can be turned off from What Xolace remembers: declined, it never checks in", async () => {
		await seenOnSundays([0, 1, 2]);
		const { page } = await user.t.query(api.memory.remember.itemsPage, {
			paginationOpts: { cursor: null, numItems: 10 },
		});
		expect(page).toEqual([
			expect.objectContaining({ checksIn: true, mark: "guess" }),
		]);
		await user.t.mutation(api.memory.remember.decline, {
			itemId: (await storedMoment())._id,
		});
		await sweepAt(CHECK_IN_AT);
		expect(await checkIns()).toEqual([]);
		// Seen again, it stays off.
		await toldAt(sunday(4));
		expect(await moments()).toEqual([]);
		expect(await candidates()).toEqual([]);
	});

	it("stays a guess they can turn off, even once they say it's right", async () => {
		await seenOnSundays([0, 1, 2]);
		await user.t.mutation(api.memory.remember.confirm, {
			itemId: (await storedMoment())._id,
		});
		const { page } = await user.t.query(api.memory.remember.itemsPage, {
			paginationOpts: { cursor: null, numItems: 10 },
		});
		expect(page).toEqual([
			expect.objectContaining({
				checksIn: true,
				mark: "guess",
				waiting: false,
			}),
		]);
	});

	it("goes nowhere once forgotten, and isn't learnt again in other words", async () => {
		await seenOnSundays([0, 1, 2]);
		await user.t.mutation(api.memory.remember.forget, {
			itemId: (await storedMoment())._id,
		});
		await sweepAt(CHECK_IN_AT);
		expect(await checkIns()).toEqual([]);
		// Within its undo window, in other words: nothing new is learnt.
		replyWith([{ ...SUNDAYS, text: "Sunday nights are heavy for them." }]);
		await toldAt(Date.UTC(2026, 11, 17, 12));
		expect(await moments()).toEqual([]);
		expect(
			await user.root.run((ctx) => ctx.db.query("memory_items").collect())
		).toEqual([
			expect.objectContaining({
				forgetId: expect.anything(),
				sightings: 3,
				text: SUNDAYS.text,
			}),
		]);
	});

	it("keeps its fortnight when it comes up again a few days after one", async () => {
		await seenOnSundays([0, 1, 2]);
		await sweepAt(CHECK_IN_AT);
		await user.root.run(async (ctx) => {
			for (const row of await ctx.db.query("event_check_ins").collect()) {
				await ctx.db.delete("event_check_ins", row._id);
			}
		});
		// Tuesday the 22nd: Sunday the 27th is within the fortnight.
		replyWith([SUNDAYS]);
		await toldAt(Date.UTC(2026, 11, 22, 12));
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2027-01-03" }),
		]);
	});

	it("plans its next even when today's could not go", async () => {
		await seenOnSundays([0, 1, 2]);
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: (await storedMoment())._id,
		});
		await sweepAt(CHECK_IN_AT);
		expect(await checkIns()).toEqual([]);
		await user.t.mutation(api.memory.remember.undoForget, { forgetId });
		expect(await candidates()).toEqual([
			expect.objectContaining({ date: "2027-01-03" }),
		]);
	});
});

describe("a backfill's anticipated moments (#1087)", () => {
	it("check in for no recurrence that stopped coming up", async () => {
		// Three Sundays in September, read only now, as the backfill reads.
		const september = Date.UTC(2026, 8, 6, 19);
		replyWith([SUNDAYS]);
		for (const n of [0, 1, 2]) {
			await toldAt(sunday(2) + n * HOUR, VENT, {
				createdAt: september + n * 7 * DAY,
			});
		}
		expect(model.calls[0]?.user).toContain("Sunday 6 September 2026");
		// Kept as a moment for them to see, never checked in on, and never
		// around now for the mirror and Talk.
		expect(await moments()).toEqual([
			expect.objectContaining({ sightings: 3 }),
		]);
		expect(await candidates()).toEqual([]);
		vi.setSystemTime(Date.UTC(2026, 11, 20, 12));
		expect((await turnMemory("talk")).profile ?? "").not.toContain(
			"Around now"
		);
	});

	it("check in a week apart at most, however many it finds at once", async () => {
		const MONDAYS = {
			...SUNDAYS,
			moment: { every: "week", on: 1, part: "morning" },
			quote: "Mondays at the office",
			text: "Monday mornings tend to weigh on them, at the office.",
		};
		// Each day's session holds both: one read, as the backfill reads.
		replyWith([SUNDAYS, MONDAYS]);
		for (const n of [0, 1, 2]) {
			await toldAt(sunday(n), `${VENT} Mondays at the office too.`);
		}
		expect(await moments()).toHaveLength(2);
		// A week apart at least: Sunday the 20th, then Monday the 28th.
		expect((await candidates()).map((c) => c.date).sort()).toEqual([
			"2026-12-20",
			"2026-12-28",
		]);
		// Sent, Sunday's next waits a week past Monday's: the 10th, not the 3rd.
		await sweepAt(CHECK_IN_AT);
		expect((await candidates()).map((c) => c.date).sort()).toEqual([
			"2026-12-28",
			"2027-01-10",
		]);
	});
});

describe("an anticipated moment in the mirror and Talk (#1087)", () => {
	it("is around now on its day, with their words and what helped", async () => {
		await keepTool("A walk round the park helps them.", "when work gets loud");
		await keepTool(
			"Texting their sister Ama helps them on a Sunday night.",
			"the Sunday dread before Monday at work"
		);
		await seenOnSundays([0, 1, 2]);
		vi.setSystemTime(Date.UTC(2026, 11, 20, 12));
		const { profile } = await turnMemory("talk");
		expect(profile).toContain("Around now for them, as your guess");
		expect(profile).toContain("Sunday evenings: Sunday evenings tend to weigh");
		expect(profile).toContain('"the Monday dread with my manager"');
		expect(profile).toContain(
			"What helped them before: Texting their sister Ama helps them"
		);
		expect(profile).toContain("Never predict or diagnose");
		expect((await turnMemory("mirror")).profile).toContain("Around now");
		expect((await turnMemory("dailyQuote")).profile ?? "").not.toContain(
			"Around now"
		);
	});

	it("says a tool that fits nothing about it isn't tied to it", async () => {
		await keepTool(
			"A walk round the park helps them.",
			"when the flat feels small"
		);
		await seenOnSundays([0, 1, 2]);
		vi.setSystemTime(Date.UTC(2026, 11, 20, 12));
		expect((await turnMemory("talk")).profile).toContain(
			"Something that has helped them before, not tied to this time: A walk round the park"
		);
	});

	it("is not around on other days, nor before its third day", async () => {
		await seenOnSundays([0, 1]);
		vi.setSystemTime(sunday(2));
		expect((await turnMemory("talk")).profile ?? "").not.toContain(
			"Around now"
		);
		await seenOnSundays([2]);
		vi.setSystemTime(Date.UTC(2026, 11, 14, 12));
		expect((await turnMemory("talk")).profile ?? "").not.toContain(
			"Around now"
		);
	});
});
