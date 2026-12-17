// @vitest-environment edge-runtime
/**
 * Every memory model and embedding call that exists today reaches the
 * memory cost ledger (#1076), read back the way admin reads it. Failure
 * mode: a memory call that costs money and is never counted, or one counted
 * under the wrong feature. The providers are fakes that report usage the
 * way the real ones do: RAG's embed tokens, Anthropic's message id and
 * token counts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import { fittingTools, type MemoryReader, openMemory, recall } from "./gate";

const provider = vi.hoisted(() => ({
	embeds: 0,
	/** The next search fails, as a RAG outage would. */
	failSearch: false,
	messages: 0,
}));
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...(await mocks()).rateLimiterMock(),
}));
// RAG as an in-memory store whose add and text search report the tokens
// they embedded; a search given a vector embeds nothing.
vi.mock("../rag", async () => {
	const { MockEmbeddingModelV3 } = await import("ai/test");
	const fake = (await mocks()).ragFake();
	return {
		...fake,
		rag: {
			...fake.rag,
			add: async (ctx: unknown, args: Parameters<typeof fake.rag.add>[1]) => {
				await fake.rag.add(ctx, args);
				provider.embeds += 1;
				return { entryId: `entry_${provider.embeds}`, usage: { tokens: 42 } };
			},
			// Recall embeds a text query itself, once for every lane (#1078).
			options: {
				...fake.rag.options,
				textEmbeddingModel: new MockEmbeddingModelV3({
					doEmbed: async (options) => ({
						...(await fake.rag.options.textEmbeddingModel.doEmbed(options)),
						usage: { tokens: 7 },
					}),
				}),
			},
			search: async (
				ctx: unknown,
				args: Parameters<typeof fake.rag.search>[1]
			) => {
				if (provider.failSearch) {
					throw new Error("search unavailable");
				}
				return {
					...(await fake.rag.search(ctx, args)),
					usage: { tokens: typeof args.query === "string" ? 7 : 0 },
				};
			},
		},
	};
});
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: () => {
				provider.messages += 1;
				return Promise.resolve({
					content: [{ text: "{}", type: "text" }],
					id: `msg_${provider.messages}`,
					stop_reason: "end_turn",
					usage: {
						cache_creation_input_tokens: null,
						cache_read_input_tokens: null,
						input_tokens: 1000,
						output_tokens: 100,
					},
				});
			},
		},
	}),
}));
// Consolidation is started by the light pass; only start is faked.
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_1" as never;
	}
	return { ...real, WorkflowManager };
});

beforeEach(() => {
	provider.failSearch = false;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 9, 21, 12));
});
afterEach(() => {
	vi.useRealTimers();
});

/** This month's ledger rows for the user, as admin reads them. */
const ledger = async (user: SeededUser) => {
	const cost = await asAdmin(9, user.root).query(
		api.admin.memoryCost.userMemoryCost,
		{ lookup: user.profileId, now: Date.now() }
	);
	return (cost?.months[0]?.rows ?? []).map(
		({ calls, feature, inputTokens, model, outputTokens }) => ({
			calls,
			feature,
			inputTokens,
			model,
			outputTokens,
		})
	);
};

/** A classified session, as the mirror pipeline leaves it. */
const completedSession = async (user: SeededUser) => {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds heavy.",
		rawInput: "Tobi cancelled on me again",
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	return sessionId;
};

const recalled = async (
	user: SeededUser,
	query: string | number[],
	reader: MemoryReader
) => {
	const { access } = await user.root.run((ctx) =>
		openMemory(ctx, user.profileId, reader, Date.now())
	);
	await user.root.action((ctx) => recall(ctx, access, { query }));
};

describe("memory calls reach the ledger", () => {
	it("embedding a session as an episode, each re-embed counted", async () => {
		const user = await asNewUser();
		const sessionId = await completedSession(user);

		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId,
		});
		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId,
		});

		expect(await ledger(user)).toEqual([
			{
				calls: 2,
				feature: "episode",
				inputTokens: 84,
				model: "text-embedding-3-small",
				outputTokens: 0,
			},
		]);
	});

	it("a reader's recall query, under the memory profile for its writer", async () => {
		const user = await asNewUser();

		await recalled(user, "Tobi cancelled", "talk");
		await recalled(user, "Tobi cancelled", "memoryProfileWriter");
		await recalled(user, [0.1], "mirror"); // a vector: nothing embedded

		expect(await ledger(user)).toEqual([
			{
				calls: 1,
				feature: "memory_profile",
				inputTokens: 7,
				model: "text-embedding-3-small",
				outputTokens: 0,
			},
			{
				calls: 1,
				feature: "recall",
				inputTokens: 7,
				model: "text-embedding-3-small",
				outputTokens: 0,
			},
		]);
	});

	it("a check-in's tool fit, even when the search after its embed fails", async () => {
		const user = await asNewUser();
		const { access } = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "followUp", Date.now())
		);
		provider.failSearch = true;
		const errors = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);

		const ids = await user.root.action((ctx) =>
			fittingTools(ctx, access, "Did your walk help?")
		);

		errors.mockRestore();
		expect(ids).toEqual([]);
		expect(await ledger(user)).toEqual([
			{
				calls: 1,
				feature: "follow_up_fit",
				inputTokens: 7,
				model: "text-embedding-3-small",
				outputTokens: 0,
			},
		]);
	});

	it("the memory profile writer's light pass", async () => {
		const user = await asNewUser();
		const sessionId = await completedSession(user);

		await user.root.action(
			internal.ai.reflectionAgent.trigger.onSessionComplete,
			{
				emotionalProfileId: user.profileId,
				sessionId,
			}
		);

		expect(await ledger(user)).toEqual([
			{
				calls: 1,
				feature: "memory_profile",
				inputTokens: 1000,
				model: "claude-haiku-5-5",
				outputTokens: 100,
			},
		]);
	});

	it("each turn of the memory profile writer's consolidation", async () => {
		const user = await asNewUser();

		await user.root.action(
			internal.ai.reflectionAgent.consolidation.runConsolidation,
			{ emotionalProfileId: user.profileId }
		);

		expect(await ledger(user)).toEqual([
			{
				calls: 1,
				feature: "memory_profile",
				inputTokens: 1000,
				model: "claude-sonnet-5-5",
				outputTokens: 100,
			},
		]);
	});
});

describe("a memory call that starts after a wipe", () => {
	it("lands in the user's rows, even recorded within an action's limit of it", async () => {
		const user = await asNewUser();
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, {
				erasedAt: Date.now(),
			})
		);
		vi.advanceTimersByTime(60_000);
		const sessionId = await completedSession(user);

		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId,
		});
		await recalled(user, "Tobi cancelled", "talk");
		await user.root.action(
			internal.ai.reflectionAgent.trigger.onSessionComplete,
			{ emotionalProfileId: user.profileId, sessionId }
		);
		await user.root.action(
			internal.ai.reflectionAgent.consolidation.runConsolidation,
			{ emotionalProfileId: user.profileId }
		);

		expect(
			(await ledger(user)).map(({ calls, feature, model }) => ({
				calls,
				feature,
				model,
			}))
		).toEqual([
			{ calls: 1, feature: "episode", model: "text-embedding-3-small" },
			{ calls: 1, feature: "memory_profile", model: "claude-haiku-5-5" },
			{ calls: 1, feature: "memory_profile", model: "claude-sonnet-5-5" },
			{ calls: 1, feature: "recall", model: "text-embedding-3-small" },
		]);
	});
});
