// @vitest-environment edge-runtime

import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { cancelWelcome, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { checkInForTalk } from "./nextStep";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));

const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2026, 11, 20, 12);

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	store.clear();
	user = await asNewUser();
	await cancelWelcome(user.root);
});

afterEach(() => {
	vi.useRealTimers();
});

// A card opened without a session: what an event check-in will make (#1249).
async function seedCard(
	fields: Partial<Doc<"follow_up_cards">> = {}
): Promise<Id<"follow_up_cards">> {
	return await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How did the interview go?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			status: "ready",
			tier: "standard",
			workflowId: "wf_sessionless" as WorkflowId,
			...fields,
		})
	);
}

async function seedSessionCard(
	fields: Partial<Doc<"follow_up_cards">> = {}
): Promise<Id<"follow_up_cards">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: fields.createdAt ?? Date.now(),
		state: "completed",
	});
	return await seedCard({
		sessionId,
		workflowId: "wf_session" as WorkflowId,
		...fields,
	});
}

const cardsLeft = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("follow_up_cards").collect())
			.map((c) => (c.sessionId ? "session" : "sessionless"))
			.sort()
	);

describe("a follow-up card without a session (#1231)", () => {
	it("shows in You's follow-ups, waiting and in the history", async () => {
		const cardId = await seedCard();

		const open = await user.t.query(api.followUps.profileOpenCards, {});
		const history = await user.t.query(api.followUps.listForProfilePage, {
			paginationOpts: { cursor: null, numItems: 10 },
		});

		expect(open.waiting.map((c) => c._id)).toEqual([cardId]);
		expect(history.page.map((c) => c._id)).toEqual([cardId]);
	});

	it("takes an answer and words shared, and everything they schedule runs", async () => {
		const cardId = await seedCard({ status: "shown" });

		const outcome = await user.t.mutation(api.followUps.resolveCard, {
			cardId,
			response: "lighter",
		});
		const recorded = await user.t.mutation(api.followUpResponses.record, {
			cardId,
			reflectionText: "Walking there first helped.",
			shareRequested: true,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect([outcome, recorded]).toEqual(["accepted", true]);
		const card = await user.root.run((ctx) =>
			ctx.db.get("follow_up_cards", cardId)
		);
		expect(card).toMatchObject({ status: "resolved", userResponse: "lighter" });
		const failed = await user.root.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect())
				.filter((job) => job.state.kind === "failed")
				.map((job) => job.name)
		);
		expect(failed).toEqual([]);
	});

	it("is recited to Talk on its own time, never from before memory was last turned on", async () => {
		const answered = {
			status: "resolved" as const,
			userResponse: "lighter" as const,
		};
		const fresh = await seedCard(answered);
		const before = await seedCard({ ...answered, createdAt: NOW - DAY });
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (prefs) {
				await ctx.db.patch("preferences", prefs._id, {
					personalMemoryResumedAt: NOW - DAY / 2,
				});
			}
		});

		const recite = (cardId: Id<"follow_up_cards">) =>
			user.root.run((ctx) => checkInForTalk(ctx, user.profileId, cardId, NOW));

		expect(await recite(fresh)).not.toBeNull();
		expect(await recite(before)).toBeNull();
	});
});

describe("erasing a person's follow-up cards, with and without a session (#1231)", () => {
	it("the data wipe takes both", async () => {
		await seedCard();
		await seedSessionCard();

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await cardsLeft()).toEqual([]);
	});

	it("account deletion takes both", async () => {
		await seedCard();
		await seedSessionCard();
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);

		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});

		expect(await cardsLeft()).toEqual([]);
	});

	it("retention takes both past the cutoff, and leaves recent ones", async () => {
		const old = NOW - 400 * DAY;
		await seedCard({ createdAt: old });
		await seedSessionCard({ createdAt: old });
		await seedCard();
		await seedSessionCard();
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (prefs) {
				await ctx.db.patch("preferences", prefs._id, {
					dataRetentionPreference: "6_months",
				});
			}
		});

		await user.root.mutation(internal.jobs.dataRetention.enforce, {
			tier: "6_months",
		});

		expect(await cardsLeft()).toEqual(["session", "sessionless"]);
	});
});
