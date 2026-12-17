// @vitest-environment edge-runtime
/**
 * What Xolace remembers (#1080) and the memory profile built from items
 * (#1083): forgetting an item takes the profile's lines citing it from every
 * reader at once, undo brings them back, the purge leaves no stored line
 * citing it, and every screen action queues a rebuild. The model writing the
 * lines is the only stand-in; the store, the gate and the queue are real.
 */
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
	revenuecatMock,
} from "../test/mocks.helpers";
import { openMemory } from "./gate";

const ITEM_REF = /\b(i\d+)\b/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/** The forget workflow never runs here: the purge is called by hand. */
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_test" as never;
		cancel = async () => undefined;
	}
	return { ...real, WorkflowManager };
});

/** The profile model's reply, written from the prompt it was sent. */
const model = vi.hoisted(() => ({
	reply: (_prompt: string): string => '{"lines":[]}',
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (args: { messages: { content: string }[] }) => ({
				content: [
					{ text: model.reply(args.messages[0]?.content ?? ""), type: "text" },
				],
				id: "msg_test",
				usage: { input_tokens: 900, output_tokens: 200 },
			}),
		},
	}),
}));

const SISTER = "Their sister is Ama.";
const DEADLINE = "A deadline at work keeps them up.";

/** The ref the prompt gave the item whose sentence is `text`. */
const cite = (prompt: string, text: string) =>
	prompt
		.split("\n")
		.find((l) => l.includes(text))
		?.match(ITEM_REF)?.[1] ?? "i999";

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 11, 12, 12));
	store.clear();
	model.reply = (prompt) =>
		JSON.stringify({
			lines: [
				{ cites: [cite(prompt, SISTER)], section: "people", text: "Ama." },
				{
					cites: [cite(prompt, DEADLINE)],
					section: "weighs",
					text: "A work deadline.",
				},
			],
		});
	user = await asNewUser();
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

/** A memory item of theirs, kept from a finished session. */
async function item(
	text: string,
	overrides: Partial<Doc<"memory_items">> = {}
): Promise<Id<"memory_items">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		rawInput: "words",
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	const now = Date.now();
	return await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: now,
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: now,
			latest: true,
			origin: "stated",
			quote: text,
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text,
			type: "fact",
			version: 1,
			...overrides,
		})
	);
}

/** Queue a build and let it run. */
async function build() {
	await user.root.mutation(internal.memory.profile.queueBuild, {
		profileId: user.profileId,
	});
	await user.root.mutation(internal.memory.profile.claimBuilds, {});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

/** A built profile with one line citing their sister, one their deadline. */
async function twoLines() {
	const sister = await item(SISTER, { type: "person" });
	await item(DEADLINE);
	await build();
	return sister;
}

const profile = async () =>
	(
		await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "mirror", Date.now())
		)
	).profile;

const storedRow = () =>
	user.root.run((ctx) =>
		ctx.db
			.query("memory_profiles")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique()
	);

const queued = () =>
	user.root.run(
		async (ctx) => (await ctx.db.query("memory_profile_queue").collect()).length
	);

const emptyQueue = () =>
	user.root.run(async (ctx) => {
		for (const row of await ctx.db.query("memory_profile_queue").collect()) {
			await ctx.db.delete("memory_profile_queue", row._id);
		}
	});

describe("forgetting an item the memory profile cites", () => {
	it("hides its lines from every reader at once, and undo brings them back", async () => {
		const sister = await twoLines();
		expect(await profile()).toContain("Ama.");

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: sister,
		});

		for (const reader of ["mirror", "talk"] as const) {
			const read = (
				await user.root.run((ctx) =>
					openMemory(ctx, user.profileId, reader, Date.now())
				)
			).profile;
			expect(read).not.toContain("Ama.");
			expect(read).toContain("A work deadline.");
		}

		await user.t.mutation(api.memory.remember.undoForget, { forgetId });

		expect(await profile()).toContain("Ama.");
	});

	it("leaves no stored line citing it once the purge runs", async () => {
		const sister = await twoLines();
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: sister,
		});

		await user.root.mutation(internal.memory.forget.purgeForgotten, {
			forgetId,
		});

		const row = await storedRow();
		expect(row?.lines.map((l) => l.text)).toEqual(["A work deadline."]);
		expect(JSON.stringify(row?.lines)).not.toContain(sister);
		expect(await queued()).toBe(1);
	});
});

describe("every action on What Xolace remembers", () => {
	it("queues a rebuild of the memory profile: confirm, decline, forget, undo, correct", async () => {
		const told = await item(SISTER, { type: "person" });
		const guess = await item("Walks seem to help them settle.", {
			origin: "inferred",
			quote: undefined,
		});
		const other = await item("They want a quieter job.", {
			origin: "inferred",
			quote: undefined,
		});
		await emptyQueue();

		await user.t.mutation(api.memory.remember.confirm, { itemId: guess });
		expect(await queued()).toBe(1);
		await emptyQueue();

		await user.t.mutation(api.memory.remember.decline, { itemId: other });
		expect(await queued()).toBe(1);
		await emptyQueue();

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: told,
		});
		expect(await queued()).toBe(1);
		await emptyQueue();

		await user.t.mutation(api.memory.remember.undoForget, { forgetId });
		expect(await queued()).toBe(1);
		await emptyQueue();

		await user.t.mutation(api.memory.remember.correct, {
			itemId: told,
			text: "Their sister is Abena.",
		});
		expect(await queued()).toBe(1);
	});
});
