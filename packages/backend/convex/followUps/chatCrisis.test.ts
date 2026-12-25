// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { ACUTE_NUDGE_BODY } from "../ai/prompts/followUpCardWriter";
import { minReturnGapForTier } from "../lib/followUpCadence";
import { openChat, seedSession } from "../test/fixtures.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { must } from "../test/must.helpers";
// The fake clock doesn't wait for a job's module to load, so it is loaded already.
import "./chatCrisis";

const workflows = vi.hoisted(() => ({
	cancelled: [] as string[],
	started: 0,
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = () => {
			workflows.started += 1;
			return Promise.resolve(`wf_chat_${workflows.started}` as never);
		};
		cancel = (_ctx: unknown, id: WorkflowId) => {
			workflows.cancelled.push(id);
			return Promise.resolve();
		};
	}
	return { ...real, WorkflowManager };
});

type Chat = Awaited<ReturnType<typeof openChat>>;
type Card = Doc<"follow_up_cards">;

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12) });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	workflows.cancelled = [];
	workflows.started = 0;
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

const raise = ({ conversationId, root, seeker }: Chat) =>
	root.mutation(internal.escalation.events.create, {
		actionTaken: "resources_shown",
		chatConversationId: conversationId,
		emotionalProfileId: seeker.profileId,
		resourcesPresented: [],
		source: "chat",
		triggerConfidence: 0.9,
		triggerEvidence: "Chat check: crisis (0.90)",
		triggerType: "explicit_crisis_language",
	});

async function escalate(chat: Chat) {
	await raise(chat);
	await vi.advanceTimersByTimeAsync(1000);
}

const cardsOf = ({ root }: Chat) =>
	root.run((ctx) => ctx.db.query("follow_up_cards").collect());

/** The one with no session. */
const crisisCard = async (chat: Chat) =>
	must(
		(await cardsOf(chat)).find(
			({ sessionId, tier }) => tier === "acute" && !sessionId
		),
		"the crisis card"
	);

const nudge = async ({ root }: Chat, { _id, workflowId }: Card) => {
	await root.mutation(internal.followUps.sendFollowUpNudge, {
		workflowId: must(workflowId, "a workflow"),
	});
	return await root.run((ctx) =>
		ctx.db
			.query("outreach")
			.withIndex("by_follow_up", (q) => q.eq("followUpId", _id))
			.collect()
	);
};

describe("the follow-up after a crisis in chat", () => {
	it("is nudged, waits when they open the app, and takes their answer", async () => {
		const chat = await openChat();
		const { t } = chat.seeker;
		await escalate(chat);
		const card = await crisisCard(chat);
		// Not in the same sitting.
		await t.mutation(api.followUps.markReturn, {});
		expect(await t.query(api.followUps.waiting.getWaitingCard, {})).toBeNull();

		vi.setSystemTime(Date.now() + minReturnGapForTier("acute"));
		expect(await nudge(chat, card)).toMatchObject([
			{ content: { body: ACUTE_NUDGE_BODY }, tier: "acute" },
		]);

		await t.mutation(api.followUps.markReturn, {});
		expect(
			await t.query(api.followUps.waiting.getWaitingCard, {})
		).toMatchObject({ _id: card._id, escalationDerived: true, tier: "acute" });
		expect(workflows.cancelled).toEqual([card.workflowId]);

		await t.mutation(api.followUps.markShown, { cardId: card._id });
		await t.mutation(api.followUps.resolveCard, {
			cardId: card._id,
			response: "heavier",
		});
		await vi.advanceTimersByTimeAsync(1000);
		expect(await crisisCard(chat)).toMatchObject({
			status: "resolved",
			userResponse: "heavier",
		});
		expect(await t.query(api.followUps.waiting.getWaitingCard, {})).toBeNull();
	});

	it.each(["pending", "ready", "shown"] as const)(
		"takes the place of a session's that is %s, which never nudges again",
		async (status) => {
			const chat = await openChat();
			const { profileId } = chat.seeker;
			const sessionId = await seedSession(chat.root, profileId, {
				state: "completed",
			});
			const old = await chat.root.run(async (ctx) => {
				const id = await ctx.db.insert("follow_up_cards", {
					cardText: "How's it sitting now?",
					createdAt: Date.now(),
					emotionalProfileId: profileId,
					escalationDerived: false,
					sessionId,
					status,
					tier: "acute",
					workflowId: "wf_session" as WorkflowId,
				});
				return must(await ctx.db.get("follow_up_cards", id), "the old card");
			});

			await escalate(chat);

			expect(workflows.cancelled).toEqual(["wf_session"]);
			expect(await cardsOf(chat)).toMatchObject([
				{ _id: old._id, status: "superseded" },
				{ status: "pending", tier: "acute", workflowId: "wf_chat_1" },
			]);
			expect(await nudge(chat, old)).toEqual([]);
			expect(await nudge(chat, await crisisCard(chat))).toHaveLength(1);
		}
	);

	it("isn't started for someone who has been taken off the event", async () => {
		const chat = await openChat();
		await raise(chat);
		await chat.root.run(async (ctx) => {
			const event = must(
				await ctx.db.query("escalation_events").first(),
				"the event"
			);
			await ctx.db.patch("escalation_events", event._id, {
				emotionalProfileId: undefined,
			});
		});
		await vi.advanceTimersByTimeAsync(1000);
		expect(await cardsOf(chat)).toEqual([]);
	});
});
