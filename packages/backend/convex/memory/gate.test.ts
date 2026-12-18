// @vitest-environment edge-runtime
/**
 * The one memory gate (#1075) through its interface: what a reader gets back
 * with personal memory on and off, around crisis sessions, and from episodes
 * whose session is gone. Episodes are written by the real ingestion into an
 * in-memory RAG fake, so recall searches what production would have stored.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
// Set to make the keyword lane's search throw, as a full-text outage would.
const keywordLane = vi.hoisted(() => ({ fails: false }));
vi.mock("../rag", () => {
	const fake = ragFake(store);
	return {
		...fake,
		rag: {
			...fake.rag,
			search: async (
				ctx: unknown,
				args: Parameters<typeof fake.rag.search>[1]
			) => {
				if (keywordLane.fails && args.searchType === "text") {
					throw new Error("full-text search unavailable");
				}
				return await fake.rag.search(ctx, args);
			},
		},
	};
});
vi.mock("../lib/aggregates", () => aggregatesMock());

const PROFILE = "Keeps coming back to the deadline at work.";

async function setMemory(who: SeededUser, on: boolean) {
	await who.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", who.profileId))
			.unique();
		if (!prefs) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			personalMemoryEnabled: on,
		});
	});
}

async function writeProfile(who: SeededUser) {
	await who.root.run(async (ctx) => {
		const id = await ctx.db.insert("semantic_profiles", {
			createdAt: Date.now(),
			emotionalProfileId: who.profileId,
			recurringThemes: PROFILE,
			version: 1,
			writerVersion: "test",
		});
		await ctx.db.patch("emotional_profiles", who.profileId, {
			currentSemanticProfileId: id,
		});
	});
}

/** A classified, embedded session, as the mirror pipeline leaves it. */
async function remembered(
	who: SeededUser,
	rawInput: string,
	words: string[],
	session: Partial<Doc<"sessions">> = {},
	understood: Partial<Doc<"emotional_metadata">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(who.root, who.profileId, {
		mirrorText: "That sounds heavy.",
		rawInput,
		state: "completed",
		...session,
	});
	await seedMetadata(who.root, sessionId, who.profileId, {
		riskFlag: session.safeguardLevel === "crisis",
		userLanguageTags: words,
		...understood,
	});
	await who.root.action(internal.episodicMemory.ingestSession, { sessionId });
	return sessionId;
}

const read = (who: SeededUser, reader: MemoryReader = "talk") =>
	who.root.run((ctx) => openMemory(ctx, who.profileId, reader, Date.now()));

const recalled = async (
	who: SeededUser,
	query: string,
	reader: MemoryReader = "talk"
) => {
	const { access } = await read(who, reader);
	return await who.root.action((ctx) => recall(ctx, access, { query }));
};

const moments = async (who: SeededUser) => {
	const { access } = await read(who);
	return await who.root.run((ctx) => recentMoments(ctx, access, { limit: 5 }));
};

let user: SeededUser;
beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
	store.clear();
	keywordLane.fails = false;
	user = await asNewUser();
});

afterEach(() => {
	vi.useRealTimers();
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

describe("hybrid recall (#1077)", () => {
	it("recalls a name said once, in a session mostly about something else", async () => {
		// Closer in meaning to what they say now than the session with Tobi in it.
		for (let i = 0; i < 12; i++) {
			await remembered(user, `I was there again with them, day ${i}`, []);
		}
		const tobi = await remembered(
			user,
			"Long day of meetings and emails, the quarterly report due Friday, the printer jammed twice, lunch skipped. Tobi rang after dinner.",
			[]
		);

		const found = await recalled(user, "Tobi was there again with me");
		expect(found.matches.map((m) => m.key)).toContain(tobi);
	});

	it("brings back varied moments, not three versions of one heavy day", async () => {
		const day = { primaryEmotion: "fear", thematicTags: ["school"] };
		const heavyDay = [
			await remembered(
				user,
				"Exam stress again, could not sleep",
				["exam stress"],
				{},
				day
			),
			await remembered(
				user,
				"Exam stress again, could not eat",
				["exam stress"],
				{},
				day
			),
			await remembered(
				user,
				"Exam stress again, could not focus",
				["exam stress"],
				{},
				day
			),
		];
		const helped = await remembered(
			user,
			"Studying for the exam with Ade helped the stress",
			["helped"],
			{},
			{ primaryEmotion: "joy", thematicTags: ["school", "friends"] }
		);
		const trigger = await remembered(
			user,
			"My sister asked about the exam and I snapped",
			["snapped"],
			{},
			{ primaryEmotion: "anger", thematicTags: ["family"] }
		);

		const keys = (await recalled(user, "exam stress again")).matches.map(
			(m) => m.key
		);
		expect(keys).toHaveLength(3);
		expect(
			keys.filter((k) => heavyDay.includes(k as Id<"sessions">))
		).toHaveLength(1);
		expect(keys).toEqual(expect.arrayContaining([helped, trigger]));
	});

	it("keeps two days of one feeling and theme that say different things", async () => {
		const praised = await remembered(
			user,
			"My manager praised the launch in front of everyone",
			[]
		);
		const late = await remembered(
			user,
			"Missed the train and walked into the standup late",
			[]
		);

		const keys = (await recalled(user, "how the week went")).matches.map(
			(m) => m.key
		);
		expect(keys).toEqual(expect.arrayContaining([praised, late]));
	});

	it("recalls and connects a rare word said once, not only a name", async () => {
		for (let i = 0; i < 12; i++) {
			await remembered(user, `I was there again with them, day ${i}`, []);
		}
		const dentist = await remembered(
			user,
			"Long day of meetings and emails, the quarterly report due Friday, lunch skipped, then the dentist at six.",
			[]
		);

		const found = await recalled(user, "the dentist was there again");
		expect(found.matches.find((m) => m.key === dentist)?.weak).toBe(false);
	});

	it("still recalls by meaning when the keyword lane fails", async () => {
		const id = await remembered(user, "A good walk by the river today", []);
		keywordLane.fails = true;

		const found = await recalled(user, "a good walk by the river");
		expect(found.failed).toBeUndefined();
		expect(found.matches.map((m) => m.key)).toEqual([id]);
	});
});

describe("the calibrated score (#1077)", () => {
	it("scores each match from 0 to 1, and flags a weak one rather than dropping it", async () => {
		const id = await remembered(user, "A good walk by the river today", [
			"fresh air",
		]);

		const close = await recalled(user, "a good walk by the river");
		const distant = await recalled(user, "my car broke down on the motorway");

		expect(close.matches).toEqual([
			expect.objectContaining({ key: id, weak: false }),
		]);
		expect(distant.matches).toEqual([
			expect.objectContaining({ key: id, weak: true }),
		]);
		for (const found of [close, distant]) {
			const [match] = found.matches;
			expect(match?.score).toBeGreaterThanOrEqual(0);
			expect(match?.score).toBeLessThanOrEqual(1);
			expect(found.score).toBe(match?.score);
		}
		expect(close.score).toBeGreaterThan(distant.score ?? 1);
	});

	it("rates a past session holding a name the person just said as connected", async () => {
		for (let i = 0; i < 12; i++) {
			await remembered(user, `I was there again with them, day ${i}`, []);
		}
		const tobi = await remembered(
			user,
			"Long day of meetings and emails, the quarterly report due Friday, the printer jammed twice, lunch skipped. Tobi rang after dinner.",
			[]
		);

		const found = await recalled(user, "Tobi was there again with me");
		expect(found.matches.find((m) => m.key === tobi)?.weak).toBe(false);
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
