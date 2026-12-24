import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	minReturnGapForTier,
	WAITING_CARD_LIFETIME_MS,
} from "../lib/followUpCadence";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

beforeEach(() => {
	vi.useFakeTimers();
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
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "pending",
			tier: "standard",
			workflowId: `wf_waiting_${workflowSeq}` as WorkflowId,
			...fields,
		})
	);
}

const readCard = (user: SeededUser, cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

const waitingCard = (user: SeededUser) =>
	user.t.query(api.followUps.waiting.getWaitingCard, {});

async function advance(user: SeededUser, ms: number) {
	vi.advanceTimersByTime(ms);
	await user.root.finishInProgressScheduledFunctions();
}

const outreachFor = (user: SeededUser, cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) =>
		ctx.db
			.query("outreach")
			.withIndex("by_follow_up", (q) => q.eq("followUpId", cardId))
			.collect()
	);

async function backAndShown(
	user: SeededUser,
	tier: Doc<"follow_up_cards">["tier"]
) {
	const cardId = await seedCard(user, { tier });
	vi.advanceTimersByTime(minReturnGapForTier(tier));
	await user.t.mutation(api.followUps.markReturn, {});
	await user.t.mutation(api.followUps.markShown, { cardId });
	return cardId;
}

describe("shown-card expiry", () => {
	it("expires silently: no nudge, no outreach", async () => {
		const user = await asNewUser();
		const cardId = await backAndShown(user, "acute");
		const scheduledIds = () =>
			user.root.run(async (ctx) =>
				(await ctx.db.system.query("_scheduled_functions").collect()).map(
					(f) => f._id
				)
			);
		vi.setSystemTime(Date.now() + WAITING_CARD_LIFETIME_MS);
		const before = await scheduledIds();

		await user.root.mutation(internal.followUps.waiting.expireShownCard, {
			cardId,
		});

		expect((await readCard(user, cardId))?.status).toBe("expired");
		expect(await outreachFor(user, cardId)).toEqual([]);
		expect(await scheduledIds()).toEqual(before);
	});

	it("leaves an answered card alone", async () => {
		const user = await asNewUser();
		const cardId = await backAndShown(user, "elevated");
		await user.t.mutation(api.followUps.resolveCard, {
			cardId,
			response: "lighter",
		});

		await advance(user, WAITING_CARD_LIFETIME_MS);

		expect(await readCard(user, cardId)).toMatchObject({
			status: "resolved",
			userResponse: "lighter",
		});
	});
});

describe("followUps.waiting.getWaitingCard", () => {
	it("returns a shown card inside the re-show cooldown", async () => {
		const user = await asNewUser();
		const cardId = await backAndShown(user, "acute");
		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", cardId, { escalationDerived: true })
		);

		expect(await user.t.query(api.followUps.getReadyCard, {})).toBeNull();
		const { createdAt } = (await readCard(user, cardId)) ?? {};
		expect(await waitingCard(user)).toEqual({
			_id: cardId,
			anchor: expect.objectContaining({ kind: "mirror" }),
			cardText: "How's it sitting now?",
			createdAt,
			escalationDerived: true,
			shown: true,
			tier: "acute",
		});
	});

	it("never returns another person's card", async () => {
		const owner = await asNewUser();
		const other = await asNewUser(2, owner.root);
		await seedCard(owner, { readyAt: Date.now(), status: "ready" });
		await seedCard(owner, { firstShownAt: Date.now(), status: "shown" });

		expect(await waitingCard(other)).toBeNull();
	});
});
