// @vitest-environment edge-runtime
/**
 * #1103: the server, not the app, says what a follow-up asks and which
 * answers it offers. Every follow-up carries its anchor (the mirror, for now),
 * the anchor's question and its answers, each with how it reads.
 *
 * What can go wrong: an acute follow-up offers the four answers meant for a
 * gentler one; the question drifts from `cardText`, which old builds, the
 * nudge and the widget still read; another person's card is readable by id; a
 * resolve with an anchor answer stores it beside the wrong response, or
 * stores an answer the follow-up never offered; resolving the old way breaks.
 */
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
// The resolve event reads the plan.
vi.mock("../revenuecat", () => revenuecatMock(false));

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

// Resolving schedules the stretch evaluation and the tool credit; fake timers
// keep them from firing after the test (they have their own coverage).
beforeEach(() => {
	vi.useFakeTimers();
	h.captured = [];
});
afterEach(() => {
	vi.useRealTimers();
});

let workflowSeq = 0;

async function seedCard(
	user: SeededUser,
	fields: Partial<Doc<"follow_up_cards">> = {}
): Promise<Id<"follow_up_cards">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	workflowSeq += 1;
	return await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How's the thing with your sister sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "ready",
			tier: "standard",
			workflowId: `wf_anchor_${workflowSeq}` as WorkflowId,
			...fields,
		})
	);
}

const TODAYS_FOUR = [
	{ answer: "lighter", label: "Feeling lighter", response: "lighter" },
	{
		answer: "still_here",
		label: "Still sitting with it",
		response: "still_here",
	},
	{ answer: "heavier", label: "Got heavier", response: "heavier" },
	{ answer: "processed", label: "I worked through it", response: "processed" },
];
const TODAYS_TWO = [
	{
		answer: "still_here",
		label: "Still sitting with it",
		response: "still_here",
	},
	{ answer: "lighter", label: "Feeling lighter", response: "lighter" },
];

describe("a waiting follow-up's anchor", () => {
	it("asks from the mirror with today's four answers", async () => {
		const user = await asNewUser();
		await seedCard(user, { tier: "elevated" });

		const card = await user.t.query(api.followUps.waiting.getWaitingCard, {});

		expect(card?.anchor).toEqual({
			answers: TODAYS_FOUR,
			kind: "mirror",
			question: "How's the thing with your sister sitting now?",
		});
		// Old builds keep reading the feeling question.
		expect(card?.cardText).toBe(
			"How's the thing with your sister sitting now?"
		);
	});

	it("keeps an acute follow-up to today's two", async () => {
		const user = await asNewUser();
		await seedCard(user, {
			cardText: "We're still here.",
			escalationDerived: true,
			tier: "acute",
		});

		const card = await user.t.query(api.followUps.waiting.getWaitingCard, {});

		expect(card?.anchor).toEqual({
			answers: TODAYS_TWO,
			kind: "mirror",
			question: "We're still here.",
		});
	});
});

describe("a follow-up's anchor by id", () => {
	it("answers its owner for a superseded card, which stays answerable", async () => {
		const user = await asNewUser();
		const cardId = await seedCard(user, { status: "superseded" });

		const anchor = await user.t.query(api.followUps.waiting.getAnchor, {
			cardId,
		});

		expect(anchor).toEqual({
			answers: TODAYS_FOUR,
			kind: "mirror",
			question: "How's the thing with your sister sitting now?",
		});
	});

	it("tells no one else", async () => {
		const owner = await asNewUser();
		const other = await asNewUser(2, owner.root);
		const cardId = await seedCard(owner);

		const anchor = await other.t.query(api.followUps.waiting.getAnchor, {
			cardId,
		});

		expect(anchor).toBeNull();
	});
});

const readCard = (user: SeededUser, cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

const resolved = () =>
	h.captured
		.filter((c) => c.event === "follow_up_resolved")
		.map((c) => c.properties);

describe("answering a follow-up", () => {
	it("stores the anchor's answer beside the response it reads as", async () => {
		const user = await asNewUser();
		const cardId = await seedCard(user, { status: "shown" });

		await user.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "processed",
			cardId,
			response: "processed",
		});

		expect(await readCard(user, cardId)).toMatchObject({
			anchorAnswer: "processed",
			status: "resolved",
			userResponse: "processed",
		});
		expect(resolved()).toEqual([
			expect.objectContaining({
				anchor_answer: "processed",
				anchor_kind: "mirror",
				response: "processed",
			}),
		]);
	});

	it("reads an answer the way its anchor says, whatever response came with it", async () => {
		const user = await asNewUser();
		const cardId = await seedCard(user, { status: "shown" });

		await user.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "heavier",
			cardId,
			response: "lighter",
		});

		expect(await readCard(user, cardId)).toMatchObject({
			anchorAnswer: "heavier",
			userResponse: "heavier",
		});
	});

	it("keeps only the response when the answer isn't one this follow-up offers", async () => {
		const user = await asNewUser();
		const cardId = await seedCard(user, { status: "shown", tier: "acute" });

		await user.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "heavier",
			cardId,
			response: "still_here",
		});

		const card = await readCard(user, cardId);
		expect(card?.userResponse).toBe("still_here");
		expect(card?.anchorAnswer).toBeUndefined();
		expect(resolved()[0]).not.toHaveProperty("anchor_answer");
	});

	it("still resolves the old way, with a response alone", async () => {
		const user = await asNewUser();
		const cardId = await seedCard(user, { status: "shown" });

		await user.t.mutation(api.followUps.resolveCard, {
			cardId,
			response: "lighter",
		});

		const card = await readCard(user, cardId);
		expect(card?.userResponse).toBe("lighter");
		expect(card?.anchorAnswer).toBeUndefined();
		expect(resolved()).toEqual([
			expect.objectContaining({ anchor_kind: "mirror", response: "lighter" }),
		]);
		expect(resolved()[0]).not.toHaveProperty("anchor_answer");
	});
});
