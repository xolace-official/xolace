// @vitest-environment edge-runtime
/**
 * Erased words stay erased (#1082 review): a data wipe that lands while a
 * memory model is replying leaves that reply nothing to keep. Neither
 * extraction nor a correction saves an item, a read mark or a lane entry for
 * what the wipe took. The wipe runs inside the mocked model call, so it
 * finishes between the read and the save.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(true));

/** The model's reply, and what happens while it is being written. */
const model = vi.hoisted(() => ({
	during: null as null | (() => Promise<void>),
	reply: '{"items":[]}',
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async () => {
				await model.during?.();
				return {
					content: [{ text: model.reply, type: "text" }],
					id: "msg_1",
					usage: { input_tokens: 1200, output_tokens: 300 },
				};
			},
		},
	}),
}));

const SAID = "It was my brother who shouted at me at Christmas, not my dad.";
const DAD = "Their dad shouted at them at Christmas.";
const BROTHER = "Their brother shouted at them at Christmas.";

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.reply = '{"items":[]}';
	model.during = null;
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

async function finished(rawInput: string): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds like a lot.",
		rawInput,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	return sessionId;
}

/** The wipe as `requestDataWipe` starts it: flagged, then drained. */
async function requestWipe() {
	vi.advanceTimersByTime(1000);
	await user.root.run((ctx) =>
		ctx.db.patch("emotional_profiles", user.profileId, {
			dataWipeInProgress: true,
			erasedAt: Date.now(),
		})
	);
}

async function wipe() {
	await requestWipe();
	await user.root.mutation(internal.jobs.dataWipe.wipe, {
		emotionalProfileId: user.profileId,
	});
}

const left = () =>
	user.root.run(async (ctx) => ({
		extractions: (await ctx.db.query("memory_item_extractions").collect())
			.length,
		items: (await ctx.db.query("memory_items").collect()).map((i) => i.text),
		lane: [...store.keys()].filter((k) => k.includes("|item:")).length,
	}));

describe("a wipe while the model replies", () => {
	it("leaves extraction nothing to save or embed, once the wipe has finished", async () => {
		const sessionId = await finished("My sister Ama is visiting next week.");
		model.reply = JSON.stringify({
			items: [
				{
					origin: "stated",
					quote: "My sister Ama is visiting next week",
					session: 1,
					text: "Their sister is Ama.",
					type: "person",
				},
			],
		});
		model.during = wipe;

		await user.root.mutation(internal.memory.items.enqueueExtraction, {
			sessionId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		const profile = await user.root.run((ctx) =>
			ctx.db.get("emotional_profiles", user.profileId)
		);
		// The wipe really did finish before the save.
		expect(profile?.dataWipeInProgress).not.toBe(true);
		expect(await left()).toEqual({ extractions: 0, items: [], lane: 0 });
	});

	it("leaves extraction nothing to save while the wipe is still running", async () => {
		const sessionId = await finished("My sister Ama is visiting next week.");
		model.reply = JSON.stringify({
			items: [
				{
					origin: "stated",
					quote: "My sister Ama is visiting next week",
					session: 1,
					text: "Their sister is Ama.",
					type: "person",
				},
			],
		});
		model.during = requestWipe;

		await user.root.mutation(internal.memory.items.enqueueExtraction, {
			sessionId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await left()).toEqual({ extractions: 0, items: [], lane: 0 });
	});

	it("leaves extraction nothing to save once the account is being deleted, memory settings untouched", async () => {
		const sessionId = await finished("My sister Ama is visiting next week.");
		model.reply = JSON.stringify({
			items: [
				{
					origin: "stated",
					quote: "My sister Ama is visiting next week",
					session: 1,
					text: "Their sister is Ama.",
					type: "person",
				},
			],
		});
		// No preference row: memory on at generation 0, before and after.
		model.during = async () => {
			await user.root.run((ctx) =>
				ctx.db.patch("users", user.userId, { accountStatus: "purging" })
			);
		};

		await user.root.mutation(internal.memory.items.enqueueExtraction, {
			sessionId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await left()).toEqual({ extractions: 0, items: [], lane: 0 });
	});

	it("leaves a correction nothing to save or embed", async () => {
		const earlier = await finished("my dad shouted at me at Christmas");
		await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				importance: 0.6,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				quote: "my dad shouted at me at Christmas",
				sessionId: earlier,
				sightings: 1,
				source: { kind: "session" },
				status: "suggested",
				text: DAD,
				type: "fact",
				version: 1,
			})
		);
		const sessionId = await finished(SAID);
		model.reply = JSON.stringify({
			corrections: [
				{
					quote: "It was my brother who shouted at me at Christmas, not my dad",
					ref: "i1",
					text: BROTHER,
				},
			],
		});
		model.during = requestWipe;

		const corrected = await user.root.action(
			internal.memory.corrections.correct,
			{ sessionId, words: SAID }
		);
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(corrected).toEqual([]);
		expect((await left()).items).toEqual([DAD]);
		expect((await left()).lane).toBe(0);
	});

	it("leaves the item a correction names latest when the correction's session is purged meanwhile", async () => {
		const earlier = await finished("my dad shouted at me at Christmas");
		await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				importance: 0.6,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				quote: "my dad shouted at me at Christmas",
				sessionId: earlier,
				sightings: 1,
				source: { kind: "session" },
				status: "suggested",
				text: DAD,
				type: "fact",
				version: 1,
			})
		);
		const sessionId = await finished(SAID);
		model.reply = JSON.stringify({
			corrections: [
				{
					quote: "It was my brother who shouted at me at Christmas, not my dad",
					ref: "i1",
					text: BROTHER,
				},
			],
		});
		model.during = async () => {
			await user.root.run((ctx) => ctx.db.delete("sessions", sessionId));
		};

		const corrected = await user.root.action(
			internal.memory.corrections.correct,
			{ sessionId, words: SAID }
		);

		expect(corrected).toEqual([]);
		const items = await user.root.run((ctx) =>
			ctx.db.query("memory_items").collect()
		);
		expect(items.map((i) => [i.text, i.latest])).toEqual([[DAD, true]]);
	});
});
