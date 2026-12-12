// @vitest-environment edge-runtime
/**
 * Personal memory off means off (#1075): turning it off purges what was kept,
 * leaves how sessions felt, and turning it back on starts fresh. Driven
 * through `preferences.update`, what the app calls, with episodes written by
 * real ingestion into an in-memory RAG fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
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

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());

let user: SeededUser;
beforeEach(async () => {
	vi.useFakeTimers();
	store.clear();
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
		// How the session felt stays; its words are gone from the episode.
		expect(left.understandings[0]?.primaryEmotion).toBeDefined();
		expect(stored()).toContain("emotion:");
		expect(stored()).not.toMatch(/Tobi|let down|That sounds heavy/);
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
	it("recites nothing from before: their words and mirrors stay behind", async () => {
		// Words written straight to the row, as a write already running when
		// memory went off might have left them.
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
			const { access } = await openMemory(ctx, user.profileId, "talk");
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
		// Something re-embeds the old session, as importance feedback does.
		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId: before,
		});
		vi.advanceTimersByTime(1000);
		const after: Id<"sessions"> = await remembered(
			"Tobi called to say sorry",
			[]
		);

		const { access } = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "talk")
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
