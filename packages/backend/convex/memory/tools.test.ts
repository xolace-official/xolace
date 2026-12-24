// @vitest-environment edge-runtime
import batchWorkerTest from "@convex-dev/batch-worker/test";
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	seedKitTools,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { openMemory, recall, rememberedItems } from "./gate";
import { itemKey } from "./items";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const model = vi.hoisted(() => ({ reply: '{"items":[]}' }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async () => ({
				content: [{ text: model.reply, type: "text" }],
				id: "msg_1",
				usage: { input_tokens: 1200, output_tokens: 300 },
			}),
		},
	}),
}));

const replyWith = (items: Record<string, unknown>[]) => {
	model.reply = JSON.stringify({ items });
};

const VENT =
	"Work was loud again. I went for a walk round the block and it really helped, I came back calmer.";

const WALK_TOOL = {
	importance: "medium",
	origin: "stated",
	quote: "I went for a walk round the block and it really helped",
	session: 1,
	text: "A walk round the block helps them.",
	tool: {
		how_to_tell: "They come back calmer.",
		name: "your walk round the block",
		steps: ["Step outside", "Walk once round the block"],
		when_to_use: "When work gets loud and they feel wound up.",
	},
	type: "tool",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.reply = '{"items":[]}';
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

async function finished(
	rawInput: string,
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds like a lot.",
		rawInput,
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {});
	return sessionId;
}

async function extract(...sessionIds: Id<"sessions">[]) {
	for (const sessionId of sessionIds) {
		await user.root.mutation(internal.memory.items.enqueueExtraction, {
			sessionId,
		});
	}
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

const remembered = () =>
	user.root.run(async (ctx) =>
		rememberedItems(
			ctx,
			(await openMemory(ctx, user.profileId, "memoryProfileWriter", Date.now()))
				.access,
			Date.now()
		)
	);

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

async function toolFrom(
	rawInput: string,
	proposed: Record<string, unknown> = WALK_TOOL
): Promise<{ sessionId: Id<"sessions">; toolId: Id<"memory_items"> }> {
	replyWith([proposed]);
	const sessionId = await finished(rawInput);
	await extract(sessionId);
	const tool = (await remembered()).find((i) => i.text === proposed.text);
	if (!tool) {
		throw new Error("the tool was not kept");
	}
	return { sessionId, toolId: tool.id };
}

const cardFor = (
	sessionId: Id<"sessions">,
	fields: Partial<Doc<"follow_up_cards">> = {}
) =>
	user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "shown",
			tier: "standard",
			workflowId: "wf1" as WorkflowId,
			...fields,
		})
	);

async function answer(
	cardId: Id<"follow_up_cards">,
	response: Doc<"follow_up_cards">["userResponse"] & string
) {
	vi.advanceTimersByTime(MINUTE);
	await user.t.mutation(api.followUps.resolveCard, { cardId, response });
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

const outcomes = () =>
	user.root.run((ctx) => ctx.db.query("memory_outcome_events").collect());

const weightOf = async (id: Id<"memory_items">) =>
	(await remembered()).find((i) => i.id === id)?.importance;

describe("outcomes", () => {
	it("credits nothing for a dismiss, a crisis follow-up or with memory off", async () => {
		const { sessionId, toolId } = await toolFrom(VENT);
		const before = await weightOf(toolId);

		await answer(await cardFor(sessionId), "dismissed");
		await answer(await cardFor(sessionId, { tier: "acute" }), "lighter");
		expect(await outcomes()).toEqual([]);
		expect(await weightOf(toolId)).toBe(before);

		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		await answer(await cardFor(sessionId), "lighter");
		expect(await outcomes()).toEqual([]);
	});
});

const LOUD = "work got loud again and I feel wound up";

const recallTools = async (query: string, tools = true) => {
	const { access } = await user.root.run((ctx) =>
		openMemory(ctx, user.profileId, "mirror", Date.now())
	);
	return await user.root.action((ctx) => recall(ctx, access, { query, tools }));
};

describe("recall", () => {
	it("finds a tool again once the session holding its newest version is purged (#1082 review)", async () => {
		const { toolId } = await toolFrom(VENT);
		const old = await seedSession(user.root, user.profileId, {
			createdAt: Date.now() - 400 * DAY,
		});
		await user.root.run(async (ctx) => {
			const v1 = await ctx.db.get("memory_items", toolId);
			if (!v1) {
				throw new Error("no tool");
			}
			const { _id, _creationTime, ...fields } = v1;
			await ctx.db.insert("memory_items", {
				...fields,
				chainId: toolId,
				sessionId: old,
				text: "A slow walk round the block helps them.",
				version: 2,
			});
			await ctx.db.patch("memory_items", toolId, { latest: false });
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (prefs) {
				await ctx.db.patch("preferences", prefs._id, {
					dataRetentionPreference: "6_months",
				});
			}
		});
		store.delete(`${user.profileId}|${itemKey(toolId)}`);

		await user.root.mutation(internal.jobs.dataRetention.enforce, {
			tier: "6_months",
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		const found = await recallTools(LOUD);
		expect(found.tools?.map((t) => [t.id, t.text])).toEqual([
			[toolId, "A walk round the block helps them."],
		]);
	});

	it("returns no tools with memory off, and none unless asked", async () => {
		await toolFrom(VENT);
		expect((await recallTools(LOUD, false)).tools).toBeUndefined();

		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		expect((await recallTools(LOUD)).tools ?? []).toEqual([]);
	});
});

describe("kit tools stay off what Xolace knows of them (#1189)", () => {
	const doc = (id: Id<"memory_items">) =>
		user.root.run((ctx) => ctx.db.get("memory_items", id));

	it("never versions or merges into a kit tool an extraction names by id", async () => {
		const [kitTool] = await seedKitTools(user.root, user.profileId, 1, {
			text: WALK_TOOL.text,
			whenToUse: WALK_TOOL.tool.when_to_use,
		});
		if (!kitTool) {
			throw new Error("no kit tool");
		}
		const before = await doc(kitTool);
		const sessionId = await finished(VENT);
		const said = {
			importance: 0.6,
			origin: "stated" as const,
			quote: WALK_TOOL.quote,
			text: WALK_TOOL.text,
			tool: { steps: ["Walk"], whenToUse: WALK_TOOL.tool.when_to_use },
			type: "tool" as const,
		};

		await user.root.mutation(internal.memory.items.saveItems, {
			corrections: [
				{ id: kitTool, quote: "a run", sessionId, text: "A run helps them." },
			],
			generation: 0,
			items: [
				{ item: { ...said, updates: kitTool }, sessionId },
				{ item: { ...said, sameAs: kitTool }, sessionId },
			],
			marks: [{ sessionId }],
			profileId: user.profileId,
		});

		expect(await doc(kitTool)).toEqual(before);
		const own = await user.root.run(async (ctx) =>
			(await ctx.db.query("memory_items").collect()).filter(
				(i) => i.source.kind !== "kit"
			)
		);
		expect(own.map((i) => [i.chainId, i.version])).toEqual([[undefined, 1]]);
	});
});
