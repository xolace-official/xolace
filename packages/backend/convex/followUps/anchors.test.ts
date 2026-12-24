import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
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

const TODAYS_TWO = [
	{
		answer: "still_here",
		label: "Still sitting with it",
		response: "still_here",
	},
	{ answer: "lighter", label: "Feeling lighter", response: "lighter" },
];

describe("a waiting follow-up's anchor", () => {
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
