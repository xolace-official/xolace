// @vitest-environment edge-runtime
/**
 * A correction overrides the old claim in every reader (#1082 review): the
 * episode that said "dad" and a memory profile built before the correction
 * still exist, so every reader also hears what is true now, through the gate.
 * The mirror's context and the Talk preload carry the corrected facts; a
 * recalled moment that taught the old claim carries its correction; the
 * memory profile writer reads them. Facts only, told only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { buildMemoryContext } from "../ai/prompts/articulator";
import { REFLECTION_TOOLS } from "../ai/reflectionAgent/tools";
import { talkPreload } from "../talk/remember";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { openMemory, recall } from "./gate";

const CORRECTED = /corrected/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", async () =>
	(await import("../test/mocks.helpers")).ragFake(store)
);
vi.mock("../lib/aggregates", async () =>
	(await import("../test/mocks.helpers")).aggregatesMock()
);
vi.mock("../revenuecat", async () =>
	(await import("../test/mocks.helpers")).revenuecatMock(false)
);

const DAD_SAID =
	"My dad shouted at me at Christmas and I still think about it.";
const DAD = "Their dad shouted at them at Christmas.";
const BROTHER = "Their brother shouted at them at Christmas.";

let user: SeededUser;
let dadSession: Id<"sessions">;
let laterSession: Id<"sessions">;

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
	store.clear();
	user = await asNewUser();
	dadSession = await remembered(DAD_SAID);
	laterSession = await remembered(
		"It was my brother who shouted at me at Christmas, not my dad."
	);
	await chain(
		{ sessionId: dadSession, text: DAD },
		{ sessionId: laterSession, text: BROTHER }
	);
});

afterEach(() => {
	vi.useRealTimers();
});

/** A classified, embedded session, as the mirror pipeline leaves it. */
async function remembered(rawInput: string): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds heavy.",
		rawInput,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	await user.root.action(internal.episodicMemory.ingestSession, { sessionId });
	return sessionId;
}

/** An item and the version that corrected it, as a kept correction leaves them. */
async function chain(
	was: { sessionId: Id<"sessions">; text: string },
	now: { sessionId: Id<"sessions">; text: string } & Partial<
		Doc<"memory_items">
	>
) {
	await user.root.run(async (ctx) => {
		const base = {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: Date.now(),
			origin: "stated" as const,
			sightings: 1,
			source: { kind: "session" as const },
			type: "fact" as const,
		};
		const first = await ctx.db.insert("memory_items", {
			...base,
			latest: false,
			quote: was.text,
			sessionId: was.sessionId,
			status: "suggested",
			text: was.text,
			version: 1,
		});
		await ctx.db.insert("memory_items", {
			...base,
			chainId: first,
			latest: true,
			quote: now.text,
			status: "confirmed",
			version: 2,
			...now,
		});
	});
}

async function writeProfile(text: string) {
	await user.root.run(async (ctx) => {
		const id = await ctx.db.insert("semantic_profiles", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			recurringThemes: text,
			version: 1,
			writerVersion: "test",
		});
		await ctx.db.patch("emotional_profiles", user.profileId, {
			currentSemanticProfileId: id,
		});
	});
}

describe("what every reader carries", () => {
	it("the mirror's context says what is true now, beside a profile built before it", async () => {
		await writeProfile("Christmas with their dad still weighs on them.");

		const context = await user.root.query(
			internal.ai.context.buildSessionContext,
			{ sessionId: laterSession }
		);

		expect(context.semanticProfile).toContain(
			"Christmas with their dad still weighs on them."
		);
		expect(context.semanticProfile).toContain(BROTHER);
		expect(context.semanticProfile).not.toContain(DAD);
	});

	it("the Talk preload says it, with no memory profile yet", async () => {
		const { talkMemory } = await user.root.run(async (ctx) => {
			const profile = await ctx.db.get("emotional_profiles", user.profileId);
			if (!profile) {
				throw new Error("no profile");
			}
			return await talkPreload(ctx, profile, Date.now());
		});

		expect(talkMemory).toContain(BROTHER);
	});

	it("never says a feeling, or what they never told", async () => {
		await chain(
			{ sessionId: dadSession, text: "Sunday evenings feel heavy to them." },
			{ sessionId: laterSession, text: "Sunday evenings feel fine to them." }
		);
		await chain(
			{ sessionId: dadSession, text: "They work in a bank." },
			{
				origin: "inferred",
				quote: undefined,
				sessionId: laterSession,
				status: "suggested",
				text: "They work in a school.",
			}
		);

		const { profile } = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "talk", Date.now())
		);

		expect(profile).toContain(BROTHER);
		expect(profile).not.toContain("Sunday evenings");
		expect(profile).not.toContain("school");
	});

	it("says nothing with memory off", async () => {
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (prefs) {
				await ctx.db.patch("preferences", prefs._id, {
					personalMemoryEnabled: false,
				});
			}
		});

		const memory = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "mirror", Date.now())
		);

		expect(memory.profile).toBeNull();
	});
});

describe("a recalled moment that taught the old claim", () => {
	const recalled = async () => {
		const { access } = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "mirror", Date.now())
		);
		return await user.root.action((ctx) =>
			recall(ctx, access, {
				currentSessionId: laterSession,
				query: "dad shouted at Christmas",
			})
		);
	};

	it("carries its correction to the mirror", async () => {
		const { matches } = await recalled();
		const moment = matches.find((m) => m.key === dadSession);

		expect(moment?.corrected).toEqual([BROTHER]);
		expect(buildMemoryContext(null, matches)).toContain(BROTHER);
	});

	it("carries its correction to the next Talk turn", async () => {
		const talk = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkKey: "key",
			talkMemory: "",
			// The correcting talk itself was heard already: the old moment is next.
			talkRecall: { lines: [], surfaced: [laterSession] },
		});

		await user.root.action(internal.talk.remember.recall, {
			query: "dad shouted at Christmas",
			sessionId: talk,
		});

		const session = await user.root.run((ctx) => ctx.db.get("sessions", talk));
		const line = session?.talkRecall?.lines.find((l) =>
			l.includes("My dad shouted")
		);
		expect(line).toContain(BROTHER);
	});
});

describe("the memory profile writer", () => {
	it("reads the corrected facts, and is told to drop the old claim", async () => {
		await writeProfile("Christmas with their dad still weighs on them.");

		const read = await user.root.query(
			internal.ai.reflectionAgent.toolQueries.readSemanticProfile,
			{ emotionalProfileId: user.profileId }
		);

		expect(read.corrected).toEqual([BROTHER]);
		const tool = REFLECTION_TOOLS.find(
			(t) => t.name === "read_semantic_profile"
		);
		expect(tool?.description).toMatch(CORRECTED);
	});
});
