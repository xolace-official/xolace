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
import type { AnchorAnswer } from "./anchors";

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

const model = vi.hoisted(() => ({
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

const MONDAY = Date.UTC(2026, 11, 14, 12);
const THURSDAY_EVENING = Date.UTC(2026, 11, 17, 20);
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

async function drain() {
	const now = Date.now();
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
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

async function backAt(at: number) {
	vi.setSystemTime(at);
	await user.t.mutation(api.followUps.markReturn, {});
}

const waiting = () => user.t.query(api.followUps.waiting.getWaitingCard, {});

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
});
