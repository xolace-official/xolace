// @vitest-environment edge-runtime
/**
 * The one memory gate (#1075) through its interface: what a reader gets back
 * with personal memory on and off, around crisis sessions, and from episodes
 * whose session is gone. Episodes are written by the real ingestion into an
 * in-memory RAG fake, so recall searches what production would have stored.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	ragFake,
} from "../test/mocks.helpers";
import {
	gateUnderstandings,
	type MemoryReader,
	openMemory,
	readUnderstandings,
	recall,
	recentMoments,
} from "./gate";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());

const PROFILE = "Keeps coming back to the deadline at work.";

async function setMemory(user: SeededUser, on: boolean) {
	await user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!prefs) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			personalMemoryEnabled: on,
		});
	});
}

async function writeProfile(user: SeededUser) {
	await user.root.run(async (ctx) => {
		const id = await ctx.db.insert("semantic_profiles", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			recurringThemes: PROFILE,
			version: 1,
			writerVersion: "test",
		});
		await ctx.db.patch("emotional_profiles", user.profileId, {
			currentSemanticProfileId: id,
		});
	});
}

/** A classified, embedded session, as the mirror pipeline leaves it. */
async function remembered(
	user: SeededUser,
	rawInput: string,
	words: string[],
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds heavy.",
		rawInput,
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		riskFlag: session.safeguardLevel === "crisis",
		userLanguageTags: words,
	});
	await user.root.action(internal.episodicMemory.ingestSession, { sessionId });
	return sessionId;
}

const read = (user: SeededUser, reader: MemoryReader = "talk") =>
	user.root.run((ctx) => openMemory(ctx, user.profileId, reader));

const recalled = async (
	user: SeededUser,
	query: string,
	reader: MemoryReader = "talk"
) => {
	const { access } = await read(user, reader);
	return await user.root.action((ctx) => recall(ctx, access, { query }));
};

const moments = async (user: SeededUser) => {
	const { access } = await read(user);
	return await user.root.run((ctx) => recentMoments(ctx, access, { limit: 5 }));
};

let user: SeededUser;
beforeEach(async () => {
	store.clear();
	user = await asNewUser();
});

describe("personal memory on", () => {
	it("gives a reader the memory profile, the matching episode and their words", async () => {
		await writeProfile(user);
		const id = await remembered(user, "Tobi cancelled on me again", [
			"let down",
		]);

		expect((await read(user)).profile).toContain(PROFILE);
		const found = await recalled(user, "Tobi cancelled");
		expect(found.matches.map((m) => m.key)).toEqual([id]);
		expect(found.matches[0]?.text).toContain("Tobi cancelled on me again");
		expect(found.topScore).toBeGreaterThan(0);
		expect((await moments(user))[0]?.userLanguageTags).toEqual(["let down"]);
	});
});

describe("a memory profile from before memory was turned back on", () => {
	it("is never served, even if the pointer reaches it again", async () => {
		await writeProfile(user);
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (!prefs) {
				throw new Error("no preferences row");
			}
			await ctx.db.patch("preferences", prefs._id, {
				personalMemoryResumedAt: Date.now() + 1,
			});
		});

		const memory = await read(user);
		expect(memory.profile).toBeNull();
		expect(memory.profileVersion).toBeNull();
	});
});

describe("personal memory off", () => {
	it("gives every reader no words: no memory profile, no recall, no their words", async () => {
		await writeProfile(user);
		await remembered(user, "Tobi cancelled on me again", ["let down"]);
		await setMemory(user, false);

		for (const reader of [
			"mirror",
			"talk",
			"followUp",
			"notification",
		] as const) {
			const memory = await read(user, reader);
			expect(memory.profile).toBeNull();
			expect(memory.profileVersion).toBeNull();
			expect((await recalled(user, "Tobi cancelled", reader)).matches).toEqual(
				[]
			);
		}
		const felt = await moments(user);
		expect(felt).toHaveLength(1);
		expect(felt[0]?.userLanguageTags).toEqual([]);
		expect(felt[0]?.primaryEmotion).toBeDefined();
	});

	it("stops recall begun before the switch was turned off", async () => {
		await remembered(user, "Tobi cancelled on me again", ["let down"]);
		const { access } = await read(user);
		await setMemory(user, false);

		const found = await user.root.action((ctx) =>
			recall(ctx, access, { query: "Tobi cancelled" })
		);
		expect(found.matches).toEqual([]);
	});
});

describe("crisis sessions never feed memory", () => {
	const CRISIS = "I went to Pellow Point last night. I don't want to be here.";

	it("never recalls a crisis session, even by its own words", async () => {
		await remembered(user, CRISIS, ["Pellow Point"], {
			safeguardLevel: "crisis",
		});

		const found = await recalled(user, "Pellow Point last night");
		expect(found.matches).toEqual([]);
		expect(found.topScore).toBeUndefined();
	});

	it("leaves a crisis session out of recited moments and strips its words where it counts", async () => {
		const calm = await remembered(user, "A good walk today", ["fresh air"]);
		await remembered(user, CRISIS, ["Pellow Point"], {
			safeguardLevel: "crisis",
		});

		expect((await moments(user)).map((m) => m.sessionId)).toEqual([calm]);
		const { access } = await read(user);
		const counted = await user.root.run(async (ctx) =>
			gateUnderstandings(
				ctx,
				access,
				await ctx.db
					.query("emotional_metadata")
					.withIndex("by_profile_createdAt", (q) =>
						q.eq("emotionalProfileId", user.profileId)
					)
					.collect()
			)
		);
		expect(counted).toHaveLength(2);
		expect(JSON.stringify(counted)).not.toContain("Pellow Point");
	});

	it("keeps a crisis session out of the memory profile writer, even by how it felt", async () => {
		const calm = await remembered(user, "A good walk today", ["fresh air"]);
		const crisis = await remembered(user, CRISIS, ["Pellow Point"], {
			safeguardLevel: "crisis",
		});

		const understood = async (reader: MemoryReader) => {
			const { access } = await read(user, reader);
			return (
				await user.root.run((ctx) => readUnderstandings(ctx, access, 10))
			).map((u) => u.sessionId);
		};
		expect(await understood("memoryProfileWriter")).toEqual([calm]);
		// Elsewhere it still counts by how it felt, without its words.
		expect(await understood("talk")).toEqual(
			expect.arrayContaining([calm, crisis])
		);
	});

	it("treats a talk at elevated as a crisis session", async () => {
		await remembered(user, "Standing on Pellow Point again", ["Pellow Point"], {
			entryType: "talk",
			safeguardLevel: "elevated",
		});

		expect((await recalled(user, "Pellow Point")).matches).toEqual([]);
		expect(await moments(user)).toEqual([]);
	});

	it("embeds a crisis session as how it felt, without their words", async () => {
		await remembered(user, CRISIS, ["Pellow Point"], {
			safeguardLevel: "crisis",
		});

		const stored = [...store.values()].map((e) => e.text).join("\n");
		expect(stored).toContain("emotion:");
		expect(stored).not.toContain("Pellow Point");
	});
});

describe("recall screens what the store returns", () => {
	it("never returns an episode whose session is gone", async () => {
		const id = await remembered(user, "Tobi cancelled on me again", []);
		await user.root.run((ctx) => ctx.db.delete("sessions", id));

		expect((await recalled(user, "Tobi cancelled")).matches).toEqual([]);
	});

	it("never returns another user's session, even from this user's namespace", async () => {
		const other = await asNewUser(2, user.root);
		const theirs = await remembered(other, "Tobi cancelled on me again", []);
		store.set(`${user.profileId}|${theirs}`, {
			...(store.get(`${other.profileId}|${theirs}`) as FakeRagEntry),
			namespace: user.profileId,
		});

		expect((await recalled(user, "Tobi cancelled")).matches).toEqual([]);
	});

	it("leaves out the current session and what the reader excludes", async () => {
		const a = await remembered(user, "Tobi cancelled on me", []);
		const b = await remembered(user, "Tobi cancelled again", []);
		const c = await remembered(user, "Tobi cancelled once more", []);
		const { access } = await read(user);

		const found = await user.root.action((ctx) =>
			recall(ctx, access, {
				currentSessionId: a,
				exclude: [b],
				query: "Tobi cancelled",
			})
		);
		expect(found.matches.map((m) => m.key)).toEqual([c]);
	});

	it("recalls each episode once, even when the store holds two entries for it", async () => {
		const id = await remembered(user, "Tobi cancelled on me again", []);
		// A replaced entry the store has not dropped yet, under the same key.
		store.set(`${user.profileId}|${id}|stale`, {
			...(store.get(`${user.profileId}|${id}`) as FakeRagEntry),
		});

		expect(
			(await recalled(user, "Tobi cancelled")).matches.map((m) => m.key)
		).toEqual([id]);
	});

	it("lets only the memory profile writer read daily-quote replies", async () => {
		store.set(`${user.profileId}|reply:q1`, {
			filterValues: [{ name: "status", value: "reply" }],
			key: "reply:q1",
			namespace: user.profileId,
			text: "reply to a daily thought\n\nTobi cancelled again",
		});

		expect((await recalled(user, "Tobi cancelled", "mirror")).matches).toEqual(
			[]
		);
		expect(
			(await recalled(user, "Tobi cancelled", "memoryProfileWriter")).matches
		).toHaveLength(1);
	});

	it("reports a failed embed as failed, not as nothing matched", async () => {
		const { access } = await read(user);
		const found = await user.root.action((ctx) =>
			recall(ctx, access, { query: null })
		);
		expect(found).toEqual({ failed: true, matches: [] });
	});
});
