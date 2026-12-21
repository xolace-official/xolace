// @vitest-environment edge-runtime

import batchWorkerTest from "@convex-dev/batch-worker/test";
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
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
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(() => true));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));

const model = vi.hoisted(() => ({ reply: '{"items":[]}' }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async () => ({
				content: [{ text: model.reply, type: "text" }],
				id: "msg_1",
				usage: { input_tokens: 1200, output_tokens: 300 },
			}),
		},
	}),
}));

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NOW = Date.UTC(2026, 11, 20, 12);

const CALL_WORDS = "Calling my sister Ama on the way there";
const CALL = {
	importance: "medium",
	origin: "stated",
	quote: "Calling my sister Ama",
	session: 1,
	text: "Calling their sister Ama steadies them before a big day.",
	tool: {
		how_to_tell: "you feel less alone",
		name: "calling your sister Ama",
		steps: ["Call Ama on the way"],
		when_to_use: "before a big day",
	},
	type: "tool",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	store.clear();
	user = await asNewUser();
	await cancelWelcome(user.root);
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const settle = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

// A card opened without a session or a workflow: an event check-in's (#1249).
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

async function seedWalk(usedAt: number): Promise<Id<"memory_items">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: usedAt - DAY,
		state: "completed",
	});
	return await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: usedAt - DAY,
			emotionalProfileId: user.profileId,
			importance: 0.5,
			lastSeenAt: usedAt,
			latest: true,
			origin: "stated",
			quote: "the walk round the block helped",
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text: "A walk round the block helps them.",
			tool: {
				name: "your walk round the block",
				steps: ["Step outside"],
				whenToUse: "when work gets loud",
			},
			type: "tool",
			usedAt,
			version: 1,
		})
	);
}

const setPreferences = (fields: Partial<Doc<"preferences">>) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!prefs) {
			throw new Error("a new user has preferences");
		}
		await ctx.db.patch("preferences", prefs._id, fields);
	});

const cardsLeft = () =>
	user.root.run(async (ctx) =>
		(await ctx.db.query("follow_up_cards").collect())
			.map((c) => (c.sessionId ? "session" : "sessionless"))
			.sort()
	);

async function answerAndTell(cardId: Id<"follow_up_cards">): Promise<void> {
	await user.t.mutation(api.followUps.resolveCard, {
		cardId,
		response: "lighter",
	});
	await settle();
	model.reply = JSON.stringify({ items: [CALL] });
	await user.t.mutation(api.followUps.whatHelped.tell, {
		cardId,
		shareRequested: true,
		text: CALL_WORDS,
	});
	await settle();
}

const itemOf = (text: string) =>
	user.root.run(
		async (ctx) =>
			(await ctx.db.query("memory_items").collect()).find(
				(i) => i.text === text
			) ?? null
	);

describe("a follow-up card without a session (#1231)", () => {
	it("takes an answer, learns What helped?, credits the tool used since, and shares nothing", async () => {
		const cardId = await seedCard({ createdAt: NOW - 2 * MINUTE });
		const walk = await seedWalk(NOW - MINUTE);

		await answerAndTell(cardId);

		const seen = await user.root.run(async (ctx) => ({
			card: await ctx.db.get("follow_up_cards", cardId),
			credits: await ctx.db
				.query("memory_outcome_events")
				.withIndex("by_cardId", (q) => q.eq("cardId", cardId))
				.collect(),
			kept: await ctx.db.query("memory_items").collect(),
			peers: await ctx.db.query("reflections").collect(),
			response: await ctx.db
				.query("follow_up_responses")
				.withIndex("by_card", (q) => q.eq("cardId", cardId))
				.unique(),
		}));
		const call = seen.kept.find((item) => item.text === CALL.text);
		expect(seen.card).toMatchObject({
			status: "resolved",
			userResponse: "lighter",
		});
		expect(call?.type).toBe("tool");
		expect(call && "sessionId" in call).toBe(false);
		expect(call?.source).toEqual({ kind: "user" });
		expect(seen.card?.helpedNote?.kept).toEqual([call?._id]);
		expect(seen.credits).toMatchObject([{ answer: "lighter", itemId: walk }]);
		expect(seen.credits.some((c) => "sessionId" in c)).toBe(false);
		expect(seen.response?.shareScheduledAt).toBeUndefined();
		expect(seen.peers).toEqual([]);
	});

	it("keeps no What helped? words on a card made before memory was last turned on", async () => {
		const cardId = await seedCard({ createdAt: NOW - 2 * MINUTE });
		await setPreferences({ personalMemoryResumedAt: NOW - MINUTE });

		await answerAndTell(cardId);

		const card = await user.root.run((ctx) =>
			ctx.db.get("follow_up_cards", cardId)
		);
		expect(card?.helpedNote?.at).toBeDefined();
		expect(await itemOf(CALL.text)).toBeNull();
	});

	// Starts at the mutation Talk's public action (`api.talk.live.start`) runs
	// first; the action only fetches its ElevenLabs token after it.
	it("is heard by a Talk opened from it, never from before memory was last turned on", async () => {
		const answered = {
			resolvedAt: NOW,
			status: "resolved" as const,
			userResponse: "lighter" as const,
		};
		const fresh = await seedCard(answered);
		const before = await seedCard({ ...answered, createdAt: NOW - DAY });
		await setPreferences({ personalMemoryResumedAt: NOW - DAY / 2 });

		const heard = async (checkIn: Id<"follow_up_cards">) => {
			const { sessionId } = await user.t.mutation(internal.talk.session.start, {
				checkIn,
				secret: crypto.randomUUID(),
				startedAt: Date.now(),
			});
			const talk = await user.root.run((ctx) =>
				ctx.db.get("sessions", sessionId)
			);
			return talk?.talkCheckIn?.cardId ?? null;
		};

		expect(await heard(fresh)).toBe(fresh);
		expect(await heard(before)).toBeNull();
	});
});

describe("erasing a person's follow-up cards, with and without a session (#1231)", () => {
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

	it("retention takes both past the cutoff with what their answers kept, and leaves recent ones", async () => {
		const old = NOW - 400 * DAY;
		vi.setSystemTime(old);
		const oldCard = await seedCard();
		await answerAndTell(oldCard);
		const call = await itemOf(CALL.text);
		if (!call) {
			throw new Error("the old card's words were not kept");
		}
		vi.setSystemTime(NOW);
		// Taught in a recent session, so only the card's own purge reaches the credit.
		const walk = await seedWalk(NOW);
		await user.root.run((ctx) =>
			ctx.db.insert("memory_outcome_events", {
				answer: "lighter",
				cardId: oldCard,
				createdAt: old,
				emotionalProfileId: user.profileId,
				importance: 0.6,
				itemId: walk,
			})
		);
		await seedSessionCard({ createdAt: old });
		const later = await seedCard();
		// A recent card credited what the old card's words kept: the item's purge takes it.
		await user.root.run((ctx) =>
			ctx.db.insert("memory_outcome_events", {
				answer: "lighter",
				cardId: later,
				createdAt: NOW,
				emotionalProfileId: user.profileId,
				importance: 0.6,
				itemId: call._id,
			})
		);
		await seedSessionCard();
		await setPreferences({ dataRetentionPreference: "6_months" });

		await user.root.mutation(internal.jobs.dataRetention.enforce, {
			tier: "6_months",
		});

		expect(await cardsLeft()).toEqual(["session", "sessionless"]);
		const left = await user.root.run(async (ctx) => ({
			credits: await ctx.db.query("memory_outcome_events").collect(),
			walk: await ctx.db.get("memory_items", walk),
		}));
		expect(left.credits).toEqual([]);
		expect(left.walk).not.toBeNull();
		expect(await itemOf(CALL.text)).toBeNull();
	});

	it("retention goes on past a full batch of cards without a session (#1279 review)", async () => {
		// One more than the job's batch of 50.
		for (let i = 0; i < 51; i++) {
			await seedCard({ createdAt: NOW - 400 * DAY, status: "resolved" });
		}
		await setPreferences({ dataRetentionPreference: "6_months" });

		await user.root.mutation(internal.jobs.dataRetention.enforce, {
			tier: "6_months",
		});
		await settle();

		expect(await cardsLeft()).toEqual([]);
	});
});
