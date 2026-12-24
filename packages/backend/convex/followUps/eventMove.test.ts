import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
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

const EVENT_CHECK_IN_DEC_22_KEY = /^event_check_in:[^:]+:2026-12-22$/;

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

const MONDAY = Date.UTC(2026, 11, 14, 12);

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

async function settle() {
	const now = Date.now();
	await user.root.finishAllScheduledFunctions(() =>
		vi.advanceTimersByTime(MINUTE)
	);
	vi.setSystemTime(now);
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
	sessionId: Doc<"follow_up_cards">["sessionId"]
): Promise<Doc<"follow_up_cards">> {
	if (sessionId === undefined) {
		throw new Error("a session's card has a session");
	}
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

const eventVersions = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect())
			.filter((i) => i.type === "upcoming_event")
			.sort((a, b) => a.version - b.version)
	);

const checkInsPlanned = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("event_check_ins").collect()).map((r) => ({
			date: r.date,
			dueAt: r.dueAt,
			itemId: r.itemId,
			kind: r.kind ?? "day_of",
		}))
	);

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
		expect(moved.quote).toBeUndefined();
		expect(moved.sessionId).toBeUndefined();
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

		await move(card, "2026-12-29");
		expect((await eventVersions()).at(-1)?.text).toBe(
			"They have a job interview on Thursday 17 December (moved to Tuesday 29 December)."
		);
	});

	it("sends the new day's event check-in, nothing on the old day, and no day-after push beside the follow-up's", async () => {
		const card = await anchoredOn();
		await move(card, "2026-12-22");

		expect(await sweptAt(Date.UTC(2026, 11, 17, 9))).toEqual([]);
		expect(await sweptAt(Date.UTC(2026, 11, 18, 9))).toEqual([]);
		const [day] = await sweptAt(Date.UTC(2026, 11, 22, 9));
		expect(day).toMatch(EVENT_CHECK_IN_DEC_22_KEY);
		expect(await sweptAt(Date.UTC(2026, 11, 23, 9))).toEqual([]);
	});
});

describe("the follow-up after It got moved (#1111)", () => {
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
	it("moves nothing once the event is forgotten", async () => {
		const card = await anchoredOn();
		const [told] = await eventVersions();
		await user.t.mutation(api.memory.remember.forget, { itemId: told._id });

		expect(await move(card, "2026-12-22")).toEqual({ outcome: "gone" });
		expect(await eventVersions()).toHaveLength(1);
		expect((await cardOf(card.sessionId)).anchorDate).toBe("2026-12-17");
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
});
