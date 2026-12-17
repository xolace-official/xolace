// @vitest-environment edge-runtime
/**
 * The memory generation fence (#1075): a write built from memory read before
 * personal memory went off can't land after it is turned back on and put
 * back what the purge took out. Each test turns memory off (purge run) and
 * on again while a writer is mid-flight: inside its model call or its embed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { dispatchTool } from "../ai/reflectionAgent/tools";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { openMemory } from "./gate";

const NOT_SAVED_MEMORY_TOGGLED =
	/^Not saved: personal memory was turned off or on/;
const TOBI_OR_HEAVY = /Tobi|That sounds heavy/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
// Run once, mid-call, then cleared: what happens while the call is out.
const during = vi.hoisted(() => ({
	add: null as null | (() => Promise<void>),
	// How many deletes of an episode's versions still fail.
	deleteFails: 0,
	model: null as null | (() => Promise<void>),
	reply: null as null | (() => unknown),
}));
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...(await mocks()).rateLimiterMock(),
}));
vi.mock("../rag", async () => {
	const fake = (await mocks()).ragFake(store);
	return {
		...fake,
		rag: {
			...fake.rag,
			add: async (ctx: unknown, args: Parameters<typeof fake.rag.add>[1]) => {
				const hook = during.add;
				during.add = null;
				await hook?.();
				return await fake.rag.add(ctx, args);
			},
			deleteByKey: async (
				ctx: unknown,
				args: Parameters<typeof fake.rag.deleteByKey>[1]
			) => {
				if (during.deleteFails > 0) {
					during.deleteFails -= 1;
					throw new Error("delete failed");
				}
				return await fake.rag.deleteByKey(ctx, args);
			},
		},
	};
});
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async () => {
				const hook = during.model;
				during.model = null;
				await hook?.();
				return {
					id: `msg_${crypto.randomUUID()}`,
					usage: {
						cache_creation_input_tokens: null,
						cache_read_input_tokens: null,
						input_tokens: 10,
						output_tokens: 10,
					},
					...(during.reply?.() as object),
				};
			},
		},
	}),
}));
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_1" as never;
	}
	return { ...real, WorkflowManager };
});

let user: SeededUser;
beforeEach(async () => {
	vi.useFakeTimers();
	store.clear();
	during.add = null;
	during.deleteFails = 0;
	during.model = null;
	during.reply = null;
	user = await asNewUser();
});
afterEach(() => {
	vi.useRealTimers();
});

const settle = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

async function setMemory(on: boolean) {
	await user.t.mutation(api.preferences.update, { personalMemoryEnabled: on });
	await settle();
}

/** Off, purged, and back on: what the person does while a writer is out. */
async function offAndOn() {
	await setMemory(false);
	vi.advanceTimersByTime(1000);
	await setMemory(true);
}

async function remembered(rawInput: string): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds heavy.",
		rawInput,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		userLanguageTags: [],
	});
	return sessionId;
}

const profileVersions = () =>
	user.root.run((ctx) =>
		ctx.db
			.query("semantic_profiles")
			.withIndex("by_profile_version", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

describe("a memory profile pass that read before memory went off", () => {
	it("writes no trajectory after memory is back on (the light pass)", async () => {
		const sessionId = await remembered("Tobi cancelled on me again");
		during.reply = () => ({
			content: [{ text: "Keeps getting let down by Tobi.", type: "text" }],
			stop_reason: "end_turn",
		});
		during.model = offAndOn;

		await user.root.action(
			internal.ai.reflectionAgent.trigger.onSessionComplete,
			{ emotionalProfileId: user.profileId, sessionId }
		);

		expect(await profileVersions()).toEqual([]);
	});

	it("writes no profile version after memory is back on (the consolidation)", async () => {
		during.reply = () => ({
			content: [
				{
					id: "tool_1",
					input: { recurringThemes: "Tobi keeps letting them down." },
					name: "update_profile_section",
					type: "tool_use",
				},
			],
			stop_reason: "tool_use",
		});
		during.model = offAndOn;

		await user.root.action(
			internal.ai.reflectionAgent.consolidation.runConsolidation,
			{ emotionalProfileId: user.profileId }
		);

		expect(await profileVersions()).toEqual([]);
	});

	it("reports no write, so the workflow leaves lastConsolidationAt alone", async () => {
		during.reply = () => ({
			content: [
				{
					id: "tool_1",
					input: { recurringThemes: "Tobi keeps letting them down." },
					name: "update_profile_section",
					type: "tool_use",
				},
			],
			stop_reason: "tool_use",
		});
		during.model = offAndOn;

		const wrote = await user.root.action(
			internal.ai.reflectionAgent.consolidation.runConsolidation,
			{ emotionalProfileId: user.profileId }
		);
		// The workflow's next step, which runs only on a write.
		if (wrote) {
			await user.root.mutation(
				internal.ai.reflectionAgent.consolidation.markConsolidated,
				{ emotionalProfileId: user.profileId }
			);
		}

		expect(wrote).toBe(false);
		const profile = await user.root.run((ctx) =>
			ctx.db.get("emotional_profiles", user.profileId)
		);
		expect(profile?.lastConsolidationAt).toBeUndefined();
	});
});

describe("an insight run that read before memory went off", () => {
	it("saves no insight after memory is back on", async () => {
		const sessionId = await remembered("Work weighs most on Sundays");
		const { access } = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "insights", Date.now())
		);
		const runAt = Date.now();
		await offAndOn();

		const saved = await user.root.action((ctx) =>
			dispatchTool(
				ctx,
				user.profileId,
				"write_insight",
				{
					citedSessionIds: [sessionId],
					direction: "none",
					domains: ["work"],
					kind: "relief",
					text: "Work weighs most on Sundays.",
				},
				{ insights: true, memoryGeneration: access.generation, runAt }
			)
		);

		expect(saved).toMatch(NOT_SAVED_MEMORY_TOGGLED);
		const insights = await user.root.run((ctx) =>
			ctx.db
				.query("steadiness_insights")
				.withIndex("by_emotionalProfileId_and_oldestCitedAt", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect()
		);
		expect(insights).toEqual([]);
	});
});

describe("an episode embed that read their words before memory went off", () => {
	it("leaves only how the session felt, even landing after the purge's rebuild", async () => {
		const sessionId = await remembered("Tobi cancelled on me again");
		during.add = async () => {
			await setMemory(false);
		};

		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId,
		});

		const texts = [...store.values()].map((e) => e.text).join("\n");
		expect(texts).toContain("emotion:");
		expect(texts).not.toMatch(TOBI_OR_HEAVY);
	});
});

describe("an episode embed whose redo fails after a late add", () => {
	it("is reconciled later, leaving only how the session felt", async () => {
		const sessionId = await remembered("Tobi cancelled on me again");
		during.add = async () => {
			await setMemory(false);
			// The redo's delete of the late add fails once.
			during.deleteFails = 1;
		};

		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId,
		});
		await settle();

		expect(during.deleteFails).toBe(0);
		const texts = [...store.values()].map((e) => e.text).join("\n");
		expect(texts).toContain("emotion:");
		expect(texts).not.toMatch(TOBI_OR_HEAVY);
	});
});

describe("a talk's recall that read before memory went off", () => {
	async function liveTalk() {
		return await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkKey: "key",
			talkMemory: "",
			talkRecall: { lines: [], surfaced: [] },
		});
	}

	const recallLines = (talk: Id<"sessions">) =>
		user.root.run(
			async (ctx) => (await ctx.db.get("sessions", talk))?.talkRecall?.lines
		);

	it("is dropped when it lands after memory is back on", async () => {
		const past = await remembered("Tobi cancelled on me again");
		const { access } = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "talk", Date.now())
		);
		await offAndOn();
		vi.advanceTimersByTime(1000);
		// A talk started after memory came back on.
		const talk = await liveTalk();

		await user.root.mutation(internal.talk.remember.storeRecall, {
			matches: [{ key: past, text: "Tobi cancelled on me again" }],
			memoryGeneration: access.generation,
			sessionId: talk,
		});

		expect(await recallLines(talk)).toEqual([]);
	});

	it("keeps no key of a hit whose session is gone or not recitable", async () => {
		const kept = await remembered("Work was a lot today");
		const crisis = await seedSession(user.root, user.profileId, {
			safeguardLevel: "crisis",
			state: "completed",
		});
		const gone = await remembered("Tobi cancelled on me again");
		await user.root.run((ctx) => ctx.db.delete("sessions", gone));
		const talk = await liveTalk();

		await user.root.mutation(internal.talk.remember.storeRecall, {
			matches: [
				{ key: gone, text: "Tobi cancelled on me again" },
				{ key: crisis, text: "A very hard night" },
				{ key: kept, text: "Work was a lot today" },
			],
			sessionId: talk,
		});

		const surfaced = await user.root.run(
			async (ctx) => (await ctx.db.get("sessions", talk))?.talkRecall?.surfaced
		);
		expect(surfaced).toEqual([kept]);
	});

	it("keeps no hit from a session before memory was turned back on", async () => {
		const past = await remembered("Tobi cancelled on me again");
		await offAndOn();
		vi.advanceTimersByTime(1000);
		const talk = await liveTalk();

		// No generation, as a recall scheduled by an older deploy sends.
		await user.root.mutation(internal.talk.remember.storeRecall, {
			matches: [{ key: past, text: "Tobi cancelled on me again" }],
			sessionId: talk,
		});

		expect(await recallLines(talk)).toEqual([]);
	});
});

describe("a talk's recall (#1077)", () => {
	async function heard(query: string) {
		const talk = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkKey: "key",
			talkMemory: "",
			talkRecall: { lines: [], surfaced: [] },
		});
		await user.root.action(internal.talk.remember.recall, {
			query,
			sessionId: talk,
		});
		const turn = await user.root.query(internal.talk.remember.forTurn, {
			sessionId: talk,
			talkKey: "key",
		});
		return turn?.recall ?? "";
	}

	it("lets the next turn hear what the person's line recalled, a distant link flagged as one", async () => {
		const past = await remembered("Tobi cancelled on me again");
		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId: past,
		});

		const close = await heard("Tobi cancelled on me");
		const distant = await heard("my car broke down on the motorway");

		expect(close).toContain("Tobi cancelled on me again");
		expect(close).not.toContain("faint");
		expect(distant).toContain("Tobi cancelled on me again");
		expect(distant).toContain("faint");
	});
});
