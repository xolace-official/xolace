// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { buildMemoryContext } from "../ai/prompts/articulator";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { openMemory, recall } from "./gate";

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

describe("what every reader carries", () => {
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
});
