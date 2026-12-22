// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	classificationArgs,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	ragFake,
} from "../test/mocks.helpers";
import { openMemory, readUnderstandings, recall } from "./gate";

const TOBI_LET_DOWN_OR_HEAVY = /Tobi|let down|That sounds heavy/;
const TOBI_OR_HEAVY = /Tobi|That sounds heavy/;
const TOBI_OR_LET_DOWN = /Tobi|let down/;
const TOBI_LET_DOWN_OR_SWAMPED = /Tobi|let down|swamped/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const failing = vi.hoisted(() => new Map<string, number>());
vi.mock("../rag", () => {
	const fake = ragFake(store);
	const dropKey = (
		_ctx: unknown,
		args: { key: string; namespaceId: string }
	) => {
		const live = `${args.namespaceId}|${args.key}`;
		for (const id of [...store.keys()]) {
			if (id === live || id.startsWith(`${live}|replaced|`)) {
				store.delete(id);
			}
		}
		return Promise.resolve();
	};
	return {
		...fake,
		rag: {
			...fake.rag,
			add: async (ctx: unknown, args: Parameters<typeof fake.rag.add>[1]) => {
				const fails = failing.get(args.key) ?? 0;
				if (fails > 0) {
					failing.set(args.key, fails - 1);
					throw new Error("embedding failed");
				}
				const live = store.get(`${args.namespace}|${args.key}`);
				if (live) {
					store.set(`${args.namespace}|${args.key}|replaced|${store.size}`, {
						...live,
						filterValues: [{ name: "status", value: "replaced" }],
					});
				}
				return await fake.rag.add(ctx, args);
			},
			deleteByKey: dropKey,
			deleteByKeyAsync: dropKey,
		},
	};
});
vi.mock("../lib/aggregates", () => aggregatesMock());

let user: SeededUser;
beforeEach(async () => {
	vi.useFakeTimers();
	store.clear();
	failing.clear();
	user = await asNewUser();
});
afterEach(() => {
	vi.useRealTimers();
});

const settle = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

async function remembered(rawInput: string, words: string[]) {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds heavy.",
		rawInput,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		userLanguageTags: words,
	});
	await user.root.action(internal.episodicMemory.ingestSession, { sessionId });
	return sessionId;
}

async function writeProfile() {
	await user.root.run(async (ctx) => {
		for (const version of [1, 2]) {
			const id = await ctx.db.insert("semantic_profiles", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				recurringThemes: "Tobi keeps letting them down.",
				version,
				writerVersion: "test",
			});
			await ctx.db.patch("emotional_profiles", user.profileId, {
				currentSemanticProfileId: id,
			});
		}
	});
}

const setMemory = async (on: boolean) => {
	await user.t.mutation(api.preferences.update, { personalMemoryEnabled: on });
	await settle();
};

const stored = () =>
	[...store.values()]
		.filter((e) => e.namespace === user.profileId)
		.map((e) => e.text)
		.join("\n");

describe("turning personal memory off", () => {
	it("purges the memory profile, their words in Understandings and in episodes", async () => {
		await writeProfile();
		await remembered("Tobi cancelled on me again", ["let down"]);

		await setMemory(false);

		const left = await user.root.run(async (ctx) => ({
			pointer: (await ctx.db.get("emotional_profiles", user.profileId))
				?.currentSemanticProfileId,
			understandings: await ctx.db
				.query("emotional_metadata")
				.withIndex("by_profile_createdAt", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect(),
			versions: await ctx.db
				.query("semantic_profiles")
				.withIndex("by_profile_version", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect(),
		}));
		expect(left.pointer).toBeUndefined();
		expect(left.versions).toEqual([]);
		expect(left.understandings).toHaveLength(1);
		expect(left.understandings[0]?.userLanguageTags).toEqual([]);
		expect(left.understandings[0]?.primaryEmotion).toBeDefined();
		expect(stored()).toContain("emotion:");
		expect(stored()).not.toMatch(TOBI_LET_DOWN_OR_HEAVY);
	});

	it("keeps no earlier version of an episode, which still held their words", async () => {
		const sessionId = await remembered("Tobi cancelled on me again", []);
		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId,
		});

		await setMemory(false);

		expect(stored()).toContain("emotion:");
		expect(stored()).not.toMatch(TOBI_OR_HEAVY);
	});

	it("rebuilds every episode, past one whose embed fails, on later pages too", async () => {
		const first = await remembered("Tobi cancelled on me again", ["let down"]);
		for (let i = 0; i < 25; i++) {
			vi.advanceTimersByTime(1);
			await remembered(`Tobi cancelled again, day ${i}`, ["let down"]);
		}
		failing.set(first, 1);

		await setMemory(false);

		expect(failing.get(first)).toBe(0);
		expect(stored()).toContain("emotion:");
		expect(stored()).not.toMatch(TOBI_OR_LET_DOWN);
	});

	it("never drops an episode that keeps failing: it retries slowly until it settles, and says so", async () => {
		const errors = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		const first = await remembered("Tobi cancelled on me again", ["let down"]);
		vi.advanceTimersByTime(1);
		await remembered("Work was a lot", ["swamped"]);
		failing.set(first, 7);

		await setMemory(false);

		expect(failing.get(first)).toBe(0);
		expect(stored()).toContain("emotion:");
		expect(stored()).not.toMatch(TOBI_LET_DOWN_OR_SWAMPED);
		expect(
			errors.mock.calls.some((c) => String(c[0]).includes("still failing"))
		).toBe(true);
		errors.mockRestore();
	});

	it("refuses a memory profile write from a pass already running", async () => {
		await setMemory(false);

		const written = await user.root.mutation(
			internal.semanticProfiles.createVersion,
			{
				emotionalProfileId: user.profileId,
				recurringThemes: "Tobi keeps letting them down.",
				writerVersion: "test",
			}
		);
		expect(written).toBeNull();
	});
});

describe("while personal memory is off", () => {
	it("keeps none of their words from a new session, nor in the words teaser", async () => {
		await setMemory(false);
		const sessionId = await seedSession(user.root, user.profileId, {
			state: "completed",
		});

		await user.root.mutation(
			internal.emotionalMetadata.store,
			classificationArgs({ emotionalProfileId: user.profileId, sessionId })
		);

		const row = await user.root.run((ctx) =>
			ctx.db
				.query("emotional_metadata")
				.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
				.unique()
		);
		expect(row?.userLanguageTags).toEqual([]);
		expect(row?.primaryEmotion).toBe("anxiety");
	});

	it("deletes their insights and their words teaser, keeping how sessions felt", async () => {
		await user.root.run(async (ctx) => {
			await ctx.db.insert("steadiness_insights", {
				citedSessionIds: [],
				domains: ["work"],
				emotionalProfileId: user.profileId,
				kind: "thread",
				oldestCitedAt: Date.now(),
				runAt: Date.now(),
				text: "Work weighs most on Sundays.",
				writtenAt: Date.now(),
			});
			await ctx.db.patch("emotional_profiles", user.profileId, {
				frequentWords: [{ count: 3, word: "stretched thin" }],
			});
		});

		await setMemory(false);

		const left = await user.root.run(async (ctx) => ({
			insights: await ctx.db
				.query("steadiness_insights")
				.withIndex("by_emotionalProfileId_and_oldestCitedAt", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect(),
			words: (await ctx.db.get("emotional_profiles", user.profileId))
				?.frequentWords,
		}));
		expect(left.insights).toEqual([]);
		expect(left.words).toBeUndefined();
	});
});

describe("turning personal memory back on", () => {
	it("still reads the settings back, with when it was turned back on", async () => {
		await setMemory(false);
		await setMemory(true);

		const prefs = await user.t.query(api.preferences.get, {});
		expect(prefs.personalMemoryEnabled).toBe(true);
		expect(prefs.personalMemoryResumedAt).toEqual(expect.any(Number));
		expect(prefs.personalMemoryGeneration).toBe(2);
		const context = await user.t.query(api.users.getFullContext, {});
		expect(context.preferences?.personalMemoryResumedAt).toBe(
			prefs.personalMemoryResumedAt
		);
	});

	it("serves no memory profile from before, even before the purge has run", async () => {
		await writeProfile();

		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: true,
		});

		const memory = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "talk", Date.now())
		);
		expect(memory.access.personalMemory).toBe(true);
		expect(memory.profile).toBeNull();
	});

	it("a late page of the off's purge leaves what was written once memory was back on", async () => {
		const sessionId = await seedSession(user.root, user.profileId, {
			state: "completed",
		});
		const card = (fields: Partial<Doc<"follow_up_cards">>) =>
			user.root.run((ctx) =>
				ctx.db.insert("follow_up_cards", {
					cardText: "How's it sitting now?",
					createdAt: Date.now(),
					emotionalProfileId: user.profileId,
					escalationDerived: false,
					sessionId,
					status: "resolved",
					tier: "standard",
					workflowId: "wf_purge" as WorkflowId,
					...fields,
				})
			);
		const read = (id: Id<"follow_up_cards">) =>
			user.root.run((ctx) => ctx.db.get("follow_up_cards", id));
		const older = await card({
			anchorKind: "tool",
			anchorQuestion: "Did your walk help?",
			helpedNote: { at: Date.now(), kept: [] },
		});
		vi.advanceTimersByTime(1000);

		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: true,
		});
		vi.advanceTimersByTime(1000);
		const note = { at: Date.now(), kept: [] };
		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", older, { helpedNote: note })
		);
		const newer = await card({
			anchorKind: "tool",
			anchorQuestion: "Did the breathing help?",
			helpedNote: note,
		});
		await settle();

		const olderNow = await read(older);
		expect(olderNow?.anchorKind).toBeUndefined();
		expect(olderNow?.anchorQuestion).toBeUndefined();
		expect(olderNow?.helpedNote).toEqual(note);
		expect(await read(newer)).toMatchObject({
			anchorKind: "tool",
			anchorQuestion: "Did the breathing help?",
			helpedNote: note,
		});

		await user.root.mutation(internal.memory.purge.clearFollowUpAnchors, {
			emotionalProfileId: user.profileId,
		});
		expect((await read(newer))?.anchorKind).toBeUndefined();
		expect((await read(newer))?.helpedNote).toBeUndefined();
	});

	it("brings back nothing a live talk knew before memory went off", async () => {
		const talk = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkKey: "key",
			talkMemory: "They keep coming back to Tobi.",
			talkRecall: { lines: ["Tobi cancelled on them"], surfaced: [] },
		});

		await setMemory(false);
		await setMemory(true);

		const turn = await user.root.query(internal.talk.remember.forTurn, {
			sessionId: talk,
			talkKey: "key",
		});
		expect(turn?.memory).not.toContain("Tobi");
		expect(turn?.recall).toBe("");
	});

	it("brings back nothing a reopened talk knew, behind 50 newer live sessions", async () => {
		await setMemory(false);
		await setMemory(true);
		const talk = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkKey: "key",
			talkMemory: "They keep coming back to Tobi.",
			talkMemoryGeneration: 2,
			talkRecall: { lines: ["Tobi cancelled on them"], surfaced: [] },
		});
		for (let i = 0; i < 51; i++) {
			vi.advanceTimersByTime(1);
			await seedSession(user.root, user.profileId, { state: "initiated" });
		}

		await setMemory(false);
		await setMemory(true);

		const turn = await user.root.query(internal.talk.remember.forTurn, {
			sessionId: talk,
			talkKey: "key",
		});
		expect(turn?.memory).not.toContain("Tobi");
		expect(turn?.recall).toBe("");
	});

	it("keeps no kit item a Talk's recall matched, live or ended, past a page of sessions (#1250)", async () => {
		const kitTool = await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				fromKit: true,
				importance: 0.6,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Ten minutes away",
				type: "tool",
				version: 1,
			})
		);
		const live = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkKit: { toolId: kitTool },
		});
		for (let i = 0; i < 101; i++) {
			vi.advanceTimersByTime(1);
			await seedSession(user.root, user.profileId, { state: "completed" });
		}
		vi.advanceTimersByTime(1);
		const ended = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "completed",
			talkKit: { toolId: kitTool },
		});

		await setMemory(false);

		const held = (id: Id<"sessions">) =>
			user.root.run(
				async (ctx) => (await ctx.db.get("sessions", id))?.talkKit ?? null
			);
		expect(await held(live)).toBeNull();
		expect(await held(ended)).toBeNull();
	});

	it("leaves a Talk's kit item taken after memory came back on (#1250)", async () => {
		const kitTool = await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				fromKit: true,
				importance: 0.6,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Ten minutes away",
				type: "tool",
				version: 1,
			})
		);
		const off = Date.now();
		const before = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "completed",
			talkKit: { at: off - 1, toolId: kitTool },
		});
		const after = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkKit: { at: off + 1, toolId: kitTool },
		});

		await user.root.mutation(internal.memory.purge.clearTalkKits, {
			before: off,
			emotionalProfileId: user.profileId,
		});

		const held = (id: Id<"sessions">) =>
			user.root.run(
				async (ctx) => (await ctx.db.get("sessions", id))?.talkKit ?? null
			);
		expect(await held(before)).toBeNull();
		expect(await held(after)).toEqual({ at: off + 1, toolId: kitTool });

		// Off and back on within the same millisecond: the memory generation,
		// not the clock, tells a lock stamped since apart (#1250).
		const tied = (generation: number) =>
			seedSession(user.root, user.profileId, {
				entryType: "talk",
				state: "initiated",
				talkKit: { at: off, generation, toolId: kitTool },
			});
		const stale = await tied(4);
		const fresh = await tied(6);
		await user.root.mutation(internal.memory.purge.clearTalkKits, {
			before: off,
			emotionalProfileId: user.profileId,
			generation: 5,
		});
		expect(await held(stale)).toBeNull();
		expect(await held(fresh)).toEqual({
			at: off,
			generation: 6,
			toolId: kitTool,
		});
	});

	it("carries no daily-quote reply from before into tomorrow's quote", async () => {
		const quote = (reply: string, repliedAt: number) =>
			user.root.run((ctx) =>
				ctx.db.insert("daily_quotes", {
					createdAt: repliedAt,
					date: new Date(repliedAt).toISOString().slice(0, 10),
					emotionalProfileId: user.profileId,
					isPremium: false,
					repliedAt,
					reply,
					text: "Small steps still count.",
					type: "session",
				})
			);
		await setMemory(false);
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: true,
		});
		await quote("Tobi let me down again", Date.now() - 1000);
		vi.advanceTimersByTime(1000);
		await quote("Felt lighter today", Date.now());

		const replies = await user.root.query(
			internal.ai.quotesDistiller.loadRecentReplies,
			{ emotionalProfileId: user.profileId, referenceDate: Date.now() }
		);
		expect(replies.map((r) => r.text)).toEqual(["Felt lighter today"]);
	});

	it("recites nothing from before: their words and mirrors stay behind", async () => {
		const before = await seedSession(user.root, user.profileId, {
			mirrorText: "That sounds heavy.",
			state: "completed",
		});
		await setMemory(false);
		await seedMetadata(user.root, before, user.profileId, {
			userLanguageTags: ["let down"],
		});
		await setMemory(true);
		vi.advanceTimersByTime(1000);
		const after = await seedSession(user.root, user.profileId, {
			state: "completed",
		});
		await seedMetadata(user.root, after, user.profileId, {
			userLanguageTags: ["hopeful"],
		});

		const words = await user.root.run(async (ctx) => {
			const { access } = await openMemory(
				ctx,
				user.profileId,
				"talk",
				Date.now()
			);
			return (await readUnderstandings(ctx, access, 5)).map((u) => [
				u.sessionId,
				u.userLanguageTags,
			]);
		});
		expect(Object.fromEntries(words)).toEqual({
			[after]: ["hopeful"],
			[before]: [],
		});
	});

	it("starts fresh: earlier sessions stay without words, new ones are remembered", async () => {
		const before = await remembered("Tobi cancelled on me again", []);
		await setMemory(false);
		await setMemory(true);
		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId: before,
		});
		vi.advanceTimersByTime(1000);
		const after: Id<"sessions"> = await remembered(
			"Tobi called to say sorry",
			[]
		);

		const { access } = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "talk", Date.now())
		);
		const found = await user.root.action((ctx) =>
			recall(ctx, access, { query: "Tobi" })
		);
		expect(found.matches.map((m) => m.text).join("\n")).toContain(
			"Tobi called to say sorry"
		);
		expect(stored()).not.toContain("Tobi cancelled");
		expect(found.matches.map((m) => m.key)).toContain(after);
	});
});
