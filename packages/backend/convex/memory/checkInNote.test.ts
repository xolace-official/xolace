// @vitest-environment edge-runtime
/**
 * A check-in's note (#1109, `memory/checkInNote.ts`): a retried read keeps
 * what the first one kept, and a tool named in it is never marked used in
 * the session the check-in asked about. Driven through the public functions,
 * with real extraction (the model is the only stand-in; RAG is the in-memory
 * fake).
 */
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

/** What the model "returns". */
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

/** They said the walk helped when work got loud. */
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

/** What they type under What helped?, and the tool extraction finds in it. */
const CALL_WORDS = "Calling my sister Ama on the way home";
const CALL = {
	importance: "medium",
	origin: "stated",
	quote: "Calling my sister Ama",
	session: 1,
	text: "Calling their sister Ama helps them come down after a hard day.",
	tool: {
		how_to_tell: "you feel less alone",
		name: "calling your sister Ama",
		steps: ["Call Ama on the way home"],
		when_to_use: "after a hard day",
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

/** A finished session, as the mirror pipeline leaves it. */
async function finished(mirrorText: string): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText,
		rawInput: mirrorText,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {});
	return sessionId;
}

/** Every memory item, newest version or not. */
const items = () =>
	user.root.run((ctx) => ctx.db.query("memory_items").collect());

const itemOf = async (text: string) =>
	(await items()).find((i) => i.text === text);

/** A tool they told in a session of its own, extracted and kept. */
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

/** A check-in on a fresh session, answered lighter in the app. */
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

/** Something else…: their words, and the read they send memory. */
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
	it("dates the note from the day it was said, when read after midnight", async () => {
		const cardId = await answeredCheckIn();
		// Said at 23:55 (UTC: no time zone set) on a day after the answer.
		const said = (Math.floor(Date.now() / DAY) + 1) * DAY + DAY - 5 * MINUTE;
		vi.setSystemTime(said);
		await user.t.mutation(api.followUps.whatHelped.tell, {
			cardId,
			shareRequested: false,
			text: CALL_WORDS,
		});
		const at = (await card(cardId))?.helpedNote?.at;
		expect(at).toBe(said);

		// The pool reads it past midnight: "Thursday" still dates from the day
		// they said it, not the day the read runs.
		vi.setSystemTime(said + 30 * MINUTE);
		const input = await user.root.query(internal.memory.checkInNote.noteInput, {
			at: said,
			cardId,
		});
		expect(input?.session.day).toBe(new Date(said).toISOString().slice(0, 10));
	});

	it("read again for the same note keeps what the first read kept", async () => {
		const cardId = await answeredCheckIn();
		model.reply = JSON.stringify({ items: [CALL] });
		await tell(cardId, CALL_WORDS);
		const call = await itemOf(CALL.text);
		const note = (await card(cardId))?.helpedNote;
		expect(note?.kept).toEqual([call?._id]);

		// The pool tries the same note again, as after a failure past its save.
		await user.root.action(internal.memory.checkInNote.extractNote, {
			at: note?.at ?? 0,
			cardId,
		});
		await settle();

		expect((await card(cardId))?.helpedNote).toEqual(note);
		expect((await items()).filter((i) => i.text === CALL.text)).toHaveLength(1);
		expect(
			await user.t.query(api.followUps.whatHelped.get, {
				answer: "lighter",
				cardId,
			})
		).toMatchObject({ kept: { name: "calling your sister Ama" }, told: true });
	});

	it("read again embeds a new version it kept, never one Undo would forget", async () => {
		const walk = await told(WALK);
		vi.advanceTimersByTime(DAY);
		const cardId = await answeredCheckIn();
		const LONG_WALK = {
			...WALK,
			quote: "I took the long way round the park and it helped",
			text: "A long walk round the park helps them when work gets loud.",
			// The walk, the one item they have, as the model refers to it.
			updates: "i1",
		};
		model.reply = JSON.stringify({ items: [LONG_WALK] });
		await tell(cardId, LONG_WALK.quote);
		const longer = await itemOf(LONG_WALK.text);
		expect(longer?.chainId).toBe(walk._id);
		const note = (await card(cardId))?.helpedNote;
		expect(note).toMatchObject({ kept: [], revised: [longer?._id] });

		// The save went through, its embed never did; the pool tries again.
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

	it("never marks a tool it names as used in the session the check-in asked about", async () => {
		const walk = await told(WALK);
		vi.advanceTimersByTime(DAY);
		const cardId = await answeredCheckIn();
		model.reply = JSON.stringify({ items: [WALK, CALL] });

		await tell(cardId, `${WALK.quote}. ${CALL_WORDS}`);

		// Named again: a sighting, its use still the session that told it.
		const again = await itemOf(WALK.text);
		expect(again?.sightings).toBe(2);
		expect(again?.usedAt).toBe(walk.usedAt);
		// Named first here: kept, never used.
		const call = await itemOf(CALL.text);
		expect(call?.type).toBe("tool");
		expect(call?.usedAt).toBeUndefined();
	});
});
