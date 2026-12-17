// @vitest-environment edge-runtime
/**
 * The memory backfill (#1086), through its ops functions: a run is planned
 * (its size and cost counted, nothing spent), started, paced one step at a
 * time on the memory pool, and lands what new sessions get: keyword-searchable
 * episodes, memory items through the extraction policy, and a queued memory
 * profile build. The model is the only stand-in; the policy, the store, the
 * pool and the ledger are real.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";

const DONE_OR_WAITING_LABEL = /Already read|Still waiting/;
const ANOTHER_BACKFILL = /Another backfill/;
const USERS_NAMED = /users named/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/**
 * The model: extraction gets `reply`, written from the prompt it was sent;
 * a memory profile build gets no lines. Every extraction prompt is kept.
 */
const model = vi.hoisted(() => ({
	/** Runs while the model "thinks": what happens meanwhile. */
	during: undefined as undefined | (() => Promise<unknown>),
	extractions: [] as string[],
	reply: (_prompt: string): string => '{"items":[]}',
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (args: {
				system: string;
				messages: { content: string }[];
			}) => {
				const prompt = args.messages[0]?.content ?? "";
				const extraction = args.system.startsWith("You keep a short list");
				if (extraction) {
					model.extractions.push(prompt);
					await model.during?.();
				}
				return {
					content: [
						{
							text: extraction ? model.reply(prompt) : '{"lines":[]}',
							type: "text",
						},
					],
					id: `msg_${Math.random()}`,
					usage: { input_tokens: 1200, output_tokens: 300 },
				};
			},
		},
	}),
}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 2, 12);

/** An item the model finds in every session it reads that names Ama. */
const amaFrom = (prompt: string) =>
	JSON.stringify({
		items: prompt.includes("Ama")
			? [
					{
						importance: "high",
						origin: "stated",
						quote: "My sister Ama is visiting",
						session: 1,
						text: "Their sister is Ama.",
						type: "person",
					},
				]
			: [],
	});

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	store.clear();
	model.during = undefined;
	model.extractions = [];
	model.reply = () => '{"items":[]}';
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

/** Another user `n` on the same data. */
const another = (n: number) => asNewUser(n, user.root);

/** A session of theirs `daysAgo`, finished and mirrored, as the live path leaves it. */
async function past(
	daysAgo: number,
	rawInput: string,
	overrides: Partial<Doc<"sessions">> = {},
	who: SeededUser = user
): Promise<Id<"sessions">> {
	const at = NOW - daysAgo * DAY;
	const sessionId = await seedSession(who.root, who.profileId, {
		createdAt: at,
		mirrorText: "That sounds like a lot.",
		rawInput,
		state: "completed",
		updatedAt: at,
		...overrides,
	});
	await seedMetadata(who.root, sessionId, who.profileId, {
		riskFlag: overrides.safeguardLevel === "crisis",
	});
	return sessionId;
}

const plan = (args: {
	profileIds?: Id<"emotional_profiles">[];
	fullHistory?: boolean;
}) => user.root.mutation(internal.memory.backfill.plan, args);

const status = (backfillId: Id<"memory_backfills">) =>
	user.root.query(internal.memory.backfill.status, { backfillId });

/** Let every scheduled step and pool run finish. */
const settle = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

describe("planning a backfill", () => {
	it("counts active users' sessions from the last 90 days and their cost, spending nothing", async () => {
		await past(10, "My sister Ama is visiting next week.");
		await past(80, "Work was loud again.");
		await past(120, "Too old for the window.");
		await past(5, "A long walk helped.", {}, await another(2));
		await past(200, "Nobody active lately.", {}, await another(3));

		const backfillId = await plan({});
		await settle();

		const run = await status(backfillId);
		expect(run).toMatchObject({
			calls: 2,
			sessions: 3,
			state: "ready",
			users: 2,
		});
		expect(run?.estimate.dollars).toBeGreaterThan(0);
		expect(model.extractions).toEqual([]);
	});
});

const start = (backfillId: Id<"memory_backfills">) =>
	user.root.mutation(internal.memory.backfill.start, { backfillId });

/** Their memory items' sentences, newest versions. */
const itemsOf = (who: SeededUser = user) =>
	who.root.run(async (ctx) =>
		(
			await ctx.db
				.query("memory_items")
				.withIndex("by_emotionalProfileId_and_latest", (q) =>
					q.eq("emotionalProfileId", who.profileId).eq("latest", true)
				)
				.collect()
		).map((i) => i.text)
	);

/** What the ledger holds for them, by feature. */
const ledgerFeatures = (who: SeededUser = user) =>
	who.root.run(async (ctx) => [
		...new Set(
			(
				await ctx.db
					.query("memory_cost_months")
					.withIndex(
						"by_emotionalProfileId_and_month_and_tier_and_feature_and_model",
						(q) => q.eq("emotionalProfileId", who.profileId)
					)
					.collect()
			).map((r) => r.feature)
		),
	]);

/** Whether their session has an episode in the store. */
const episodeOf = (sessionId: Id<"sessions">, who: SeededUser = user) =>
	store.has(`${who.profileId}|${sessionId}`);

describe("running a backfill", () => {
	it("gives their past sessions what a new one gets, at the backfill's cost", async () => {
		model.reply = amaFrom;
		const visit = await past(10, "My sister Ama is visiting next week.");
		const work = await past(20, "Work was loud again.");

		const backfillId = await plan({});
		await settle();
		await start(backfillId);
		await settle();

		expect(await itemsOf()).toEqual(["Their sister is Ama."]);
		// Both read in one call, as the live queue batches them.
		expect(model.extractions).toHaveLength(1);
		expect(episodeOf(visit)).toBe(true);
		expect(episodeOf(work)).toBe(true);
		// Its memory profile is queued to build, at the backfill's cost too.
		const queued = await user.root.run((ctx) =>
			ctx.db
				.query("memory_profile_queue")
				.withIndex("by_emotionalProfileId", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique()
		);
		expect(queued?.backfill).toBe(true);
		expect(await ledgerFeatures()).toEqual(["backfill"]);
		expect(await status(backfillId)).toMatchObject({
			sessionsDone: 2,
			state: "done",
			usersDone: 1,
		});
	});
});

/** Turn their personal memory off, as the app does. */
const memoryOff = (who: SeededUser = user) =>
	who.t.mutation(api.preferences.update, { personalMemoryEnabled: false });

/** A do-not-record entry of theirs, as a forget leaves one. */
const doNotRecord = (text: string, who: SeededUser = user) =>
	who.root.run((ctx) =>
		ctx.db.insert("memory_do_not_record", {
			createdAt: Date.now(),
			emotionalProfileId: who.profileId,
			text,
		})
	);

/** Plan a run, let it count, start it and let it finish. */
async function backfill(
	args: Parameters<typeof plan>[0] = {}
): Promise<Id<"memory_backfills">> {
	const backfillId = await plan(args);
	await settle();
	await start(backfillId);
	await settle();
	return backfillId;
}

describe("when a backfilled item was last seen", () => {
	it("is its session's day, not the day it was read", async () => {
		model.reply = amaFrom;
		await past(85, "My sister Ama is visiting next week.");

		await backfill();

		const [item] = await user.root.run((ctx) =>
			ctx.db
				.query("memory_items")
				.withIndex("by_emotionalProfileId_and_latest", (q) =>
					q.eq("emotionalProfileId", user.profileId).eq("latest", true)
				)
				.collect()
		);
		expect(item?.lastSeenAt).toBe(NOW - 85 * DAY);
	});

	it("is its session's day for a correction too", async () => {
		const sessionId = await past(120, "My dad shouted at me at Christmas.");
		await user.root.run(async (ctx) => {
			await ctx.db.insert("memory_item_extractions", {
				emotionalProfileId: user.profileId,
				extractedAt: NOW - 120 * DAY,
				sessionId,
			});
			await ctx.db.insert("memory_items", {
				createdAt: NOW - 120 * DAY,
				emotionalProfileId: user.profileId,
				importance: 0.5,
				lastSeenAt: NOW - 120 * DAY,
				latest: true,
				origin: "stated",
				sessionId,
				sightings: 1,
				source: { kind: "session" },
				status: "suggested",
				text: "Their dad shouted at them at Christmas.",
				type: "fact",
				version: 1,
			});
		});
		await past(85, "It was my brother who shouted, not my dad.", {
			entryType: "talk",
		});
		model.reply = () =>
			JSON.stringify({
				items: [
					{
						corrects: "i1",
						importance: "medium",
						origin: "stated",
						quote: "It was my brother who shouted, not my dad",
						session: 1,
						text: "Their brother shouted at them at Christmas.",
						type: "fact",
					},
				],
			});

		await backfill({ fullHistory: true, profileIds: [user.profileId] });

		const items = await user.root.run((ctx) =>
			ctx.db
				.query("memory_items")
				.withIndex("by_emotionalProfileId_and_latest", (q) =>
					q.eq("emotionalProfileId", user.profileId).eq("latest", true)
				)
				.collect()
		);
		expect(items).toMatchObject([
			{
				lastSeenAt: NOW - 85 * DAY,
				text: "Their brother shouted at them at Christmas.",
			},
		]);
	});
});

describe("an old session read after a newer one", () => {
	/** What the live path kept from a session a week ago. */
	async function livesInKumasi(): Promise<void> {
		const sessionId = await past(7, "I moved to Kumasi last week.");
		await user.root.run(async (ctx) => {
			await ctx.db.insert("memory_item_extractions", {
				emotionalProfileId: user.profileId,
				extractedAt: NOW - 7 * DAY,
				sessionId,
			});
			await ctx.db.insert("memory_items", {
				createdAt: NOW - 7 * DAY,
				emotionalProfileId: user.profileId,
				importance: 0.5,
				lastSeenAt: NOW - 7 * DAY,
				latest: true,
				origin: "stated",
				sessionId,
				sightings: 1,
				source: { kind: "session" },
				status: "suggested",
				text: "They live in Kumasi.",
				type: "fact",
				version: 1,
			});
		});
	}

	const accra = (how: "corrects" | "updates") => () =>
		JSON.stringify({
			items: [
				{
					[how]: "i1",
					importance: "medium",
					origin: "stated",
					quote: "I live in Accra",
					session: 1,
					text: "They live in Accra.",
					type: "fact",
				},
			],
		});

	it("never replaces what they said since", async () => {
		await livesInKumasi();
		await past(60, "I live in Accra.");
		model.reply = accra("updates");

		await backfill();

		expect(model.extractions).toHaveLength(1);
		expect(await itemsOf()).toEqual(["They live in Kumasi."]);
	});

	it("never corrects it either", async () => {
		await livesInKumasi();
		await past(60, "I live in Accra, not Kumasi.", { entryType: "talk" });
		model.reply = accra("corrects");

		await backfill();

		expect(model.extractions).toHaveLength(1);
		expect(await itemsOf()).toEqual(["They live in Kumasi."]);
	});
});

describe("what a backfill never reads", () => {
	it("a crisis session, a burned one, or anyone's with memory off", async () => {
		model.reply = amaFrom;
		await past(10, "My sister Ama is visiting.", { safeguardLevel: "crisis" });
		await past(11, "My sister Ama is visiting.", { kept: false });
		await past(12, "Work was loud again.");
		const off = await another(2);
		await past(10, "My sister Ama is visiting.", {}, off);
		await memoryOff(off);

		const backfillId = await backfill();

		expect(await status(backfillId)).toMatchObject({
			sessions: 1,
			sessionsDone: 1,
			state: "done",
			users: 1,
		});
		expect(model.extractions).toHaveLength(1);
		expect(model.extractions.join()).not.toContain("Ama");
		expect(await itemsOf()).toEqual([]);
		expect(await itemsOf(off)).toEqual([]);
	});

	it("what a do-not-record entry refuses", async () => {
		model.reply = amaFrom;
		await past(10, "My sister Ama is visiting next week.");
		await doNotRecord("Ama");

		await backfill();

		expect(model.extractions).toHaveLength(1);
		expect(await itemsOf()).toEqual([]);
	});

	it("a session the live path read or is waiting to read, nor one read twice", async () => {
		model.reply = amaFrom;
		const read = await past(10, "Already read: my sister Ama is visiting.");
		const waiting = await past(11, "Still waiting: my sister Ama is visiting.");
		await user.root.run(async (ctx) => {
			await ctx.db.insert("memory_item_extractions", {
				emotionalProfileId: user.profileId,
				extractedAt: Date.now(),
				sessionId: read,
			});
			await ctx.db.insert("memory_item_queue", {
				emotionalProfileId: user.profileId,
				sessionId: waiting,
			});
		});
		await past(12, "My sister Ama is visiting.");

		await backfill();
		const again = await backfill();

		expect(model.extractions).toHaveLength(1);
		expect(model.extractions[0]).not.toMatch(DONE_OR_WAITING_LABEL);
		expect(await status(again)).toMatchObject({ sessions: 0, state: "done" });
	});

	it("keeps nothing of a session the live path reads while it does", async () => {
		model.reply = amaFrom;
		const sessionId = await past(10, "My sister Ama is visiting.");
		model.during = () =>
			user.root.run((ctx) =>
				ctx.db.insert("memory_item_extractions", {
					emotionalProfileId: user.profileId,
					extractedAt: Date.now(),
					sessionId,
				})
			);

		await backfill();

		expect(model.extractions).toHaveLength(1);
		expect(await itemsOf()).toEqual([]);
	});
});

describe("a forget or memory off mid-run", () => {
	it("gets nothing back that was forgotten while the model read", async () => {
		model.reply = amaFrom;
		await past(10, "My sister Ama is visiting.");
		model.during = () => doNotRecord("Ama");

		const backfillId = await backfill();

		expect(await itemsOf()).toEqual([]);
		expect(await status(backfillId)).toMatchObject({ state: "done" });
	});

	it("gets nothing back, and reads no more of theirs, once memory is off", async () => {
		model.reply = amaFrom;
		for (let day = 1; day <= 10; day++) {
			await past(day, "My sister Ama is visiting.");
		}
		model.during = async () => {
			model.during = undefined;
			await memoryOff();
		};

		const backfillId = await backfill();

		expect(model.extractions).toHaveLength(1);
		expect(await itemsOf()).toEqual([]);
		expect([...store.values()].filter((e) => e.text.includes("Ama"))).toEqual(
			[]
		);
		// Memory off drops them from the run, and it finishes without them.
		expect(await status(backfillId)).toMatchObject({ state: "done" });
		expect(
			await user.root.run((ctx) =>
				ctx.db
					.query("memory_backfill_users")
					.withIndex("by_emotionalProfileId", (q) =>
						q.eq("emotionalProfileId", user.profileId)
					)
					.collect()
			)
		).toEqual([]);
	});
});

describe("pacing a backfill", () => {
	it("pauses after the step in hand and resumes from where it was left", async () => {
		model.reply = amaFrom;
		for (let day = 1; day <= 10; day++) {
			await past(day, `Day ${day}: my sister Ama is visiting.`);
		}
		const backfillId = await plan({});
		await settle();
		model.during = async () => {
			model.during = undefined;
			await user.root.mutation(internal.memory.backfill.pause, { backfillId });
		};
		await start(backfillId);
		await settle();

		expect(await status(backfillId)).toMatchObject({
			sessionsDone: 8,
			state: "paused",
		});
		expect(model.extractions).toHaveLength(1);

		await user.root.mutation(internal.memory.backfill.resume, { backfillId });
		await settle();

		expect(await status(backfillId)).toMatchObject({
			sessionsDone: 10,
			state: "done",
		});
		expect(model.extractions).toHaveLength(2);
		expect(model.extractions[1]).not.toContain("Day 10:");
	});

	it("reads each session once when resumed while a step is still reading (review)", async () => {
		model.reply = amaFrom;
		for (let day = 1; day <= 10; day++) {
			await past(day, `Day ${day}: my sister Ama is visiting.`);
		}
		const backfillId = await plan({});
		await settle();
		model.during = async () => {
			model.during = undefined;
			await user.root.mutation(internal.memory.backfill.pause, { backfillId });
			await user.root.mutation(internal.memory.backfill.resume, {
				backfillId,
			});
			// The resumed chain's step, as the pool would run it, while this
			// one is still reading.
			const run = await user.root.run((ctx) =>
				ctx.db.get("memory_backfills", backfillId)
			);
			await user.root.action(internal.memory.backfill.step, {
				backfillId,
				chain: run?.chain ?? 0,
			});
		};
		await start(backfillId);
		await settle();

		for (let day = 1; day <= 10; day++) {
			expect(
				model.extractions.filter((p) => p.includes(`Day ${day}:`))
			).toHaveLength(1);
		}
		expect(await status(backfillId)).toMatchObject({
			sessionsDone: 10,
			state: "done",
		});
	});

	it("stalls on a step that keeps failing, and resumes once it can", async () => {
		await past(10, "My sister Ama is visiting.");
		model.reply = () => "not an answer";
		const backfillId = await backfill();

		const stalled = await status(backfillId);
		expect(stalled?.state).toBe("stalled");
		expect(stalled?.lastError).toBeTruthy();
		expect(await itemsOf()).toEqual([]);

		model.reply = amaFrom;
		await user.root.mutation(internal.memory.backfill.resume, { backfillId });
		await settle();

		expect(await status(backfillId)).toMatchObject({
			sessionsDone: 1,
			state: "done",
		});
		expect(await itemsOf()).toEqual(["Their sister is Ama."]);
	});

	it("resumes past a user whose step keeps failing, when asked to", async () => {
		await past(10, "Stuck: my sister Ama is visiting.");
		const other = await another(2);
		await past(10, "My sister Ama is visiting.", {}, other);
		model.reply = (prompt) =>
			prompt.includes("Stuck:") ? "not an answer" : amaFrom(prompt);
		const backfillId = await backfill();
		expect((await status(backfillId))?.state).toBe("stalled");

		await user.root.mutation(internal.memory.backfill.resume, {
			backfillId,
			skipUser: true,
		});
		await settle();

		expect(await status(backfillId)).toMatchObject({
			sessionsDone: 1,
			state: "done",
			usersDone: 1,
			usersSkipped: 1,
		});
		expect(await itemsOf()).toEqual([]);
		expect(await itemsOf(other)).toEqual(["Their sister is Ama."]);
	});

	it("runs one at a time", async () => {
		await past(10, "Work was loud again.");
		const first = await plan({});
		const second = await plan({});
		await settle();
		await start(first);

		await expect(start(second)).rejects.toThrow(ANOTHER_BACKFILL);
	});
});

describe("the full history, for users named", () => {
	it("reads all their sessions, not only the last 90 days", async () => {
		model.reply = amaFrom;
		await past(400, "My sister Ama is visiting.");
		await past(10, "Work was loud again.", {}, await another(2));

		const backfillId = await backfill({
			fullHistory: true,
			profileIds: [user.profileId],
		});

		expect(await status(backfillId)).toMatchObject({
			scope: "users",
			sessions: 1,
			users: 1,
		});
		expect(await itemsOf()).toEqual(["Their sister is Ama."]);
	});

	it("only for users named", async () => {
		await expect(plan({ fullHistory: true })).rejects.toThrow(USERS_NAMED);
	});
});

describe("a long Talk", () => {
	it("is read to its end, its last parts by the live queue, all as the backfill's cost", async () => {
		const parts = 12;
		const lines = Array.from(
			{ length: parts },
			(_, i) => `Part ${i + 1}. ${"x".repeat(5000)}`
		);
		// A Talk's rawInput is the person's lines, as the estimate reads it.
		const sessionId = await past(10, lines.join("\n"), { entryType: "talk" });
		await user.root.run(async (ctx) => {
			for (const [seq, text] of lines.entries()) {
				await ctx.db.insert("talk_turns", {
					role: "person",
					seq,
					sessionId,
					text,
				});
			}
		});

		const backfillId = await backfill();

		expect(model.extractions).toHaveLength(parts);
		expect(model.extractions.at(-1)).toContain(`Part ${parts}.`);
		// Its parts read by the live queue are the backfill's cost too (review).
		expect(await ledgerFeatures()).toEqual(["backfill"]);
		const run = await status(backfillId);
		expect(run).toMatchObject({ sessionsDone: 1, state: "done" });
		// Its parts beyond the first are estimated as calls of their own, a
		// guess from its words (a part ends on a turn, so a few more are read).
		expect(run?.calls).toBeGreaterThanOrEqual(parts - 1);
	});
});
