// @vitest-environment edge-runtime
/**
 * Tools and outcomes (#1079, the support kit hooks): Xolace notices what
 * helps a user and keeps it as a suggested tool item; a follow-up answer
 * credits the tool used before it, and recall returns tool items beside
 * episodes. Driven through the memory module: extraction with a model whose
 * reply each test sets, a real follow-up answer, recall through the gate.
 * The model is the only stand-in; RAG is the in-memory fake.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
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
import { openMemory, rememberedItems } from "./gate";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/** What the model "returns". */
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

/** A tool as the model proposes it: they said the walk helped. */
const WALK_TOOL = {
	importance: "medium",
	origin: "stated",
	quote: "I went for a walk round the block and it really helped",
	session: 1,
	text: "A walk round the block helps them.",
	tool: {
		how_to_tell: "They come back calmer.",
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
});

/** A finished session, as the mirror pipeline leaves it. */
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

/** Queue sessions for extraction, as ingesting them does, and let it all run. */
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
			(await openMemory(ctx, user.profileId, "memoryProfileWriter")).access
		)
	);

describe("tools from what helped", () => {
	it("keeps what they said helped as a suggested tool: when, steps and how to tell", async () => {
		replyWith([WALK_TOOL]);
		await extract(await finished(VENT));

		const [tool] = await remembered();
		expect(tool).toMatchObject({
			origin: "stated",
			status: "suggested",
			text: "A walk round the block helps them.",
			told: true,
			tool: {
				howToTell: "They come back calmer.",
				steps: ["Step outside", "Walk once round the block"],
				whenToUse: "When work gets loud and they feel wound up.",
			},
			type: "tool",
		});
	});
});
