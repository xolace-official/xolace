// @vitest-environment edge-runtime
/**
 * Memory items go wherever their sources go (#1078): with the session they
 * rest on (data retention), with personal memory off, the data wipe and
 * account deletion, each with its entry in the item lane. Memory off keeps
 * the do-not-record list: what they asked memory to forget stays forgotten.
 * The deletion jobs are real; RAG is the in-memory fake.
 */

import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { itemKey } from "./items";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
// Account deletion forgets their push tokens; that component isn't mounted here.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));

const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2026, 10, 16, 12);

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	store.clear();
	user = await asNewUser();
});

afterEach(() => {
	vi.useRealTimers();
});

/** A kept item resting on `sessionId`, with its entry in the item lane. */
async function seedItem(
	sessionId: Id<"sessions">
): Promise<Id<"memory_items">> {
	const id = await user.root.run(async (ctx) => {
		const itemId = await ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			quote: "I hate mornings",
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text: "They hate mornings.",
			type: "preference",
			version: 1,
		});
		await ctx.db.insert("memory_item_extractions", {
			emotionalProfileId: user.profileId,
			extractedAt: Date.now(),
			sessionId,
		});
		return itemId;
	});
	store.set(`${user.profileId}|${itemKey(id)}`, {
		filterValues: [{ name: "status", value: "item" }],
		key: itemKey(id),
		namespace: user.profileId,
		text: "They hate mornings.",
	});
	return id;
}

async function seedDoNotRecord() {
	await user.root.run((ctx) =>
		ctx.db.insert("memory_do_not_record", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			text: "my ex",
		})
	);
}

/** What is left of a user's memory items, in the store and the lane. */
const left = () =>
	user.root.run(async (ctx) => ({
		doNotRecord: (await ctx.db.query("memory_do_not_record").collect()).length,
		extractions: (await ctx.db.query("memory_item_extractions").collect())
			.length,
		items: (await ctx.db.query("memory_items").collect()).length,
		lane: [...store.keys()].filter((k) => k.includes("|item:")).length,
		queue: (await ctx.db.query("memory_item_queue").collect()).length,
	}));

const NOTHING = { doNotRecord: 0, extractions: 0, items: 0, lane: 0, queue: 0 };

async function queueSession(sessionId: Id<"sessions">) {
	await user.root.run((ctx) =>
		ctx.db.insert("memory_item_queue", {
			emotionalProfileId: user.profileId,
			sessionId,
		})
	);
}

describe("memory items follow their sources", () => {
	it("go with the session they rest on when retention deletes it", async () => {
		const old = await seedSession(user.root, user.profileId, {
			createdAt: NOW - 400 * DAY,
		});
		const recent = await seedSession(user.root, user.profileId);
		await seedItem(old);
		await queueSession(old);
		const kept = await seedItem(recent);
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

		expect(await left()).toEqual({
			...NOTHING,
			extractions: 1,
			items: 1,
			lane: 1,
		});
		const items = await user.root.run((ctx) =>
			ctx.db.query("memory_items").collect()
		);
		expect(items.map((i) => i._id)).toEqual([kept]);
		expect(store.has(`${user.profileId}|${itemKey(kept)}`)).toBe(true);
	});

	it("go when personal memory is turned off, but the do-not-record list stays", async () => {
		const sessionId = await seedSession(user.root, user.profileId);
		await seedItem(sessionId);
		await queueSession(sessionId);
		await seedDoNotRecord();

		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await left()).toEqual({ ...NOTHING, doNotRecord: 1 });
	});

	it("go with the data wipe, the do-not-record list too", async () => {
		const sessionId = await seedSession(user.root, user.profileId);
		await seedItem(sessionId);
		await queueSession(sessionId);
		await seedDoNotRecord();

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await left()).toEqual(NOTHING);
	});

	it("go with account deletion, the do-not-record list too", async () => {
		const sessionId = await seedSession(user.root, user.profileId);
		await seedItem(sessionId);
		await queueSession(sessionId);
		await seedDoNotRecord();
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);

		// One run does it all for this little; what it schedules after (push
		// tokens, the auth record) is not memory's.
		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});

		expect(await left()).toEqual(NOTHING);
	});
});

// ---------------------------------------------------------------
// Each source, and outcome events (#1079)
// ---------------------------------------------------------------

const SOURCES: Record<string, Doc<"memory_items">["source"]> = {
	kit: { installId: "install1", kind: "kit", kitId: "exam-week", version: 2 },
	session: { kind: "session" },
	user: { kind: "user" },
};

/** A tool from each source, the session one resting on `sessionId`. */
async function seedToolOfEach(sessionId: Id<"sessions">) {
	const ids: Record<string, Id<"memory_items">> = {};
	for (const [name, source] of Object.entries(SOURCES)) {
		ids[name] = await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				importance: 0.6,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				...(name === "session" ? { quote: "the walk helped", sessionId } : {}),
				sightings: 1,
				source,
				status: name === "kit" ? "confirmed" : "suggested",
				text: `A ${name} tool helps them.`,
				tool: { steps: ["Breathe"], whenToUse: "When it gets loud." },
				type: "tool",
				usedAt: Date.now(),
				version: 1,
			})
		);
		store.set(`${user.profileId}|${itemKey(ids[name])}`, {
			filterValues: [{ name: "status", value: "item" }],
			key: itemKey(ids[name]),
			namespace: user.profileId,
			text: `A ${name} tool helps them.`,
		});
	}
	return ids;
}

/** An outcome event: a follow-up about `sessionId` credited `itemId`. */
async function seedOutcome(
	sessionId: Id<"sessions">,
	itemId: Id<"memory_items">
) {
	await user.root.run(async (ctx) => {
		const cardId = await ctx.db.insert("follow_up_cards", {
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "resolved",
			tier: "standard",
			userResponse: "lighter",
			workflowId: "wf1" as WorkflowId,
		});
		await ctx.db.insert("memory_outcome_events", {
			answer: "lighter",
			cardId,
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.7,
			itemId,
			sessionId,
		});
	});
}

/** The items left, by source, and the outcome events left. */
const leftOfEach = () =>
	user.root.run(async (ctx) => ({
		outcomes: (await ctx.db.query("memory_outcome_events").collect()).length,
		sources: (await ctx.db.query("memory_items").collect())
			.map((i) => i.source.kind)
			.sort(),
	}));

describe("every source, and what tools earned, follow their sources (#1079)", () => {
	it("retention takes what rests on the session it deletes, never a kit's or the user's", async () => {
		const old = await seedSession(user.root, user.profileId, {
			createdAt: NOW - 400 * DAY,
		});
		const recent = await seedSession(user.root, user.profileId);
		const ids = await seedToolOfEach(old);
		// A follow-up about the old session, crediting the kit's tool; a
		// recent one crediting the tool the old session taught.
		await seedOutcome(old, ids.kit as Id<"memory_items">);
		await seedOutcome(recent, ids.session as Id<"memory_items">);
		// A recent follow-up crediting the user's tool: it rests on nothing old.
		await seedOutcome(recent, ids.user as Id<"memory_items">);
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

		expect(await leftOfEach()).toEqual({
			outcomes: 1,
			sources: ["kit", "user"],
		});
		expect(
			store.has(`${user.profileId}|${itemKey(ids.kit as Id<"memory_items">)}`)
		).toBe(true);
	});

	it("memory off takes every source and every outcome", async () => {
		const sessionId = await seedSession(user.root, user.profileId);
		const ids = await seedToolOfEach(sessionId);
		await seedOutcome(sessionId, ids.kit as Id<"memory_items">);

		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await leftOfEach()).toEqual({ outcomes: 0, sources: [] });
		expect(await left()).toMatchObject({ lane: 0 });
	});

	it("the data wipe takes every source and every outcome", async () => {
		const sessionId = await seedSession(user.root, user.profileId);
		const ids = await seedToolOfEach(sessionId);
		await seedOutcome(sessionId, ids.user as Id<"memory_items">);

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await leftOfEach()).toEqual({ outcomes: 0, sources: [] });
		expect(await left()).toMatchObject({ lane: 0 });
	});

	it("account deletion takes every source and every outcome", async () => {
		const sessionId = await seedSession(user.root, user.profileId);
		const ids = await seedToolOfEach(sessionId);
		await seedOutcome(sessionId, ids.session as Id<"memory_items">);
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);

		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});

		expect(await leftOfEach()).toEqual({ outcomes: 0, sources: [] });
		expect(await left()).toMatchObject({ lane: 0 });
	});
});
