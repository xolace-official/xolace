// @vitest-environment edge-runtime
import batchWorkerTest from "@convex-dev/batch-worker/test";
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));

const model = vi.hoisted(() => ({ reply: "" }));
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

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NOTHING = '{"items":[]}';

const WALK = {
	importance: "medium",
	origin: "stated",
	quote: "I went for a walk round the block and it really helped",
	session: 1,
	text: "A walk round the block helps them when work gets loud.",
	tool: {
		how_to_tell: "you come back calmer",
		name: "your walk round the block",
		steps: ["Step outside", "Walk once round the block"],
		when_to_use: "when work gets loud",
	},
	type: "tool",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.reply = NOTHING;
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const settle = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

async function finished(mirrorText: string): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText,
		rawInput: mirrorText,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {});
	return sessionId;
}

const items = () =>
	user.root.run((ctx) => ctx.db.query("memory_items").collect());

const itemOf = async (text: string) =>
	(await items()).find((i) => i.text === text);

async function told(
	proposed: Record<string, unknown>
): Promise<Doc<"memory_items">> {
	model.reply = JSON.stringify({ items: [proposed] });
	const sessionId = await finished(String(proposed.quote));
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await settle();
	model.reply = NOTHING;
	const tool = await itemOf(String(proposed.text));
	if (!tool) {
		throw new Error("the tool was not kept");
	}
	return tool;
}

async function answeredCheckIn(): Promise<Id<"follow_up_cards">> {
	const sessionId = await finished("Work got loud.");
	const cardId = await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "shown",
			tier: "standard",
			workflowId: "wf1" as WorkflowId,
		})
	);
	vi.advanceTimersByTime(MINUTE);
	await user.t.mutation(api.followUps.resolveCard, {
		anchorAnswer: "lighter",
		cardId,
		response: "lighter",
	});
	await settle();
	return cardId;
}

async function tell(cardId: Id<"follow_up_cards">, text: string) {
	const sent = await user.t.mutation(api.followUps.whatHelped.tell, {
		cardId,
		shareRequested: false,
		text,
	});
	await settle();
	return sent;
}

const card = (cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

describe("a check-in's note", () => {
	it("read again embeds a new version it kept, never one Undo would forget", async () => {
		const walk = await told(WALK);
		vi.advanceTimersByTime(DAY);
		const cardId = await answeredCheckIn();
		const LONG_WALK = {
			...WALK,
			quote: "I took the long way round the park and it helped",
			text: "A long walk round the park helps them when work gets loud.",
			updates: "i1",
		};
		model.reply = JSON.stringify({ items: [LONG_WALK] });
		await tell(cardId, LONG_WALK.quote);
		const longer = await itemOf(LONG_WALK.text);
		expect(longer?.chainId).toBe(walk._id);
		const note = (await card(cardId))?.helpedNote;
		expect(note).toMatchObject({ kept: [], revised: [longer?._id] });

		const embedded = () =>
			[...store.entries()].filter(([, e]) => e.text.includes("park"));
		expect(embedded()).toHaveLength(1);
		for (const [key] of embedded()) {
			store.delete(key);
		}
		await user.root.action(internal.memory.checkInNote.extractNote, {
			at: note?.at ?? 0,
			cardId,
		});
		await settle();

		expect(embedded()).toHaveLength(1);
		expect((await card(cardId))?.helpedNote).toEqual(note);
	});
});
