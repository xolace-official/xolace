// @vitest-environment edge-runtime
/**
 * A Talk's corrections (#1082): nothing is read for them while the Talk
 * runs (the companion takes one in from its own prompt); once it ends,
 * extraction reads the whole talk and keeps them as new versions, through
 * the correction policy. The model is the only stand-in, as in items.test.ts.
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
import { memoryCostFor } from "./costLedger";
import { openMemory, rememberedItems } from "./gate";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/** What the model "returns", and every prompt it was sent. */
const model = vi.hoisted(() => ({
	calls: [] as { system: string; user: string }[],
	/** Runs while the model "thinks": what happens meanwhile. */
	during: undefined as undefined | (() => Promise<unknown>),
	reply: '{"items":[]}',
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (args: {
				system: string;
				messages: { content: string }[];
			}) => {
				model.calls.push({
					system: args.system,
					user: args.messages[0]?.content ?? "",
				});
				await model.during?.();
				return {
					content: [{ text: model.reply, type: "text" }],
					id: `msg_${model.calls.length}`,
					usage: { input_tokens: 1200, output_tokens: 300 },
				};
			},
		},
	}),
}));

const SAID = "It was my brother who shouted at me at Christmas, not my dad.";
const DAD = "Their dad shouted at them at Christmas.";
const BROTHER = "Their brother shouted at them at Christmas.";
/** Extraction's reply: the talk corrects known item i1. */
const CORRECTING = {
	corrects: "i1",
	importance: "medium",
	origin: "stated",
	quote: "It was my brother who shouted at me at Christmas, not my dad",
	session: 1,
	text: BROTHER,
	type: "fact",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.calls = [];
	model.during = undefined;
	model.reply = '{"items":[]}';
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const replyWith = (extracted: Record<string, unknown>[]) => {
	model.reply = JSON.stringify({ items: extracted });
};

/** An item kept from an earlier vent, as extraction leaves it. */
async function kept(text: string, quote: string): Promise<Id<"memory_items">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds like a lot.",
		rawInput: quote,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	return await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			quote,
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text,
			type: "fact",
			version: 1,
		})
	);
}

/** A finished Talk in which the person said these lines. */
async function talked(
	said: string[],
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		entryType: "talk",
		mirrorText: "That sounds like a lot.",
		rawInput: said.join("\n"),
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		riskFlag: session.safeguardLevel === "crisis",
	});
	await user.root.run(async (ctx) => {
		for (const [seq, text] of said.entries()) {
			await ctx.db.insert("talk_turns", {
				role: "person",
				seq,
				sessionId,
				text,
			});
		}
	});
	return sessionId;
}

/** Queue a session for extraction, as ingesting it does, and let it all run. */
async function extract(sessionId: Id<"sessions">) {
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

const items = () =>
	user.root.run((ctx) => ctx.db.query("memory_items").collect());

const texts = () =>
	user.root.run(async (ctx) =>
		(
			await rememberedItems(
				ctx,
				(
					await openMemory(ctx, user.profileId, "talk", Date.now())
				).access,
				Date.now()
			)
		)
			.map((i) => i.text)
			.sort()
	);

describe("a correction said in a Talk", () => {
	it("is read for by nothing while the Talk runs", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		const talk = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkKey: "key",
			talkMemory: "",
			talkRecall: { lines: [], surfaced: [] },
		});

		await user.root.mutation(internal.talk.turns.syncLines, {
			lines: [{ role: "person", text: SAID }],
			sessionId: talk,
			talkKey: "key",
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(model.calls).toEqual([]);
		expect(await texts()).toEqual([DAD]);
	});

	it("is kept once it ends, by extraction: a new version readers see, the old one no longer latest", async () => {
		const dad = await kept(DAD, "my dad shouted at me at Christmas");
		replyWith([CORRECTING]);
		const talk = await talked(["Christmas was a lot.", SAID]);

		await extract(talk);

		expect(await texts()).toEqual([BROTHER]);
		const all = await items();
		expect(all.find((i) => i._id === dad)?.latest).toBe(false);
		const now = all.find((i) => i.text === BROTHER);
		expect(now).toMatchObject({
			chainId: dad,
			latest: true,
			origin: "stated",
			sessionId: talk,
			status: "confirmed",
			version: 2,
		});
		// Kept as a correction only, never also as an item of its own.
		expect(all).toHaveLength(2);
		// Shown to the model among what is kept, to correct by ref.
		expect(model.calls[0]?.user).toContain("i1 [fact");
		expect(model.calls[0]?.system).toContain("corrects");
	});

	it("is not kept when they forgot it while the model was reading", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		replyWith([CORRECTING]);
		model.during = () =>
			user.root.run((ctx) =>
				ctx.db.insert("memory_do_not_record", {
					createdAt: Date.now(),
					emotionalProfileId: user.profileId,
					text: "my brother",
				})
			);
		const talk = await talked(["Christmas was a lot.", SAID]);

		await extract(talk);

		expect(await texts()).toEqual([DAD]);
	});

	it("costs only the extraction call it rides on", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		replyWith([CORRECTING]);

		await extract(await talked([SAID]));

		expect(model.calls).toHaveLength(1);
		const [cost] = await user.root.run((ctx) =>
			memoryCostFor(ctx, user.profileId, ["2026-10"])
		);
		const features = cost?.rows.map((r) => r.feature) ?? [];
		expect(features).toContain("memory_items");
		expect(features).not.toContain("memory_corrections");
	});

	it("never changes how they felt", async () => {
		await kept(
			"Sunday evenings feel heavy to them.",
			"Sunday evenings always feel heavy"
		);
		replyWith([
			{
				...CORRECTING,
				quote: "Sunday evenings feel fine now actually",
				text: "Sunday evenings feel fine to them.",
			},
		]);

		await extract(await talked(["Sunday evenings feel fine now actually."]));

		expect(await texts()).toEqual(["Sunday evenings feel heavy to them."]);
		expect(await items()).toHaveLength(1);
	});

	it("never rests on words they did not say", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		replyWith([{ ...CORRECTING, quote: "it was my brother all along" }]);

		await extract(await talked([SAID]));

		expect(await texts()).toEqual([DAD]);
	});

	it("keeps nothing from a crisis Talk", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		replyWith([CORRECTING]);

		await extract(await talked([SAID], { safeguardLevel: "crisis" }));

		expect(model.calls).toEqual([]);
		expect(await texts()).toEqual([DAD]);
	});

	it("keeps nothing from an elevated Talk, whose words stay private", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		replyWith([CORRECTING]);

		await extract(await talked([SAID], { safeguardLevel: "elevated" }));

		expect(await texts()).toEqual([DAD]);
	});

	it("is never kept from a vent by extraction: a vent keeps its own correction read", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		replyWith([CORRECTING]);
		const vent = await seedSession(user.root, user.profileId, {
			mirrorText: "That sounds like a lot.",
			rawInput: SAID,
			state: "completed",
		});
		await seedMetadata(user.root, vent, user.profileId);

		await extract(vent);

		expect(await texts()).toEqual([DAD]);
	});

	it("keeps a Talk's correction when a vent in the same batch names the same item first", async () => {
		await kept(DAD, "my dad shouted at me at Christmas");
		const vent = await seedSession(user.root, user.profileId, {
			mirrorText: "That sounds like a lot.",
			rawInput: `Vent: ${SAID}`,
			state: "completed",
		});
		await seedMetadata(user.root, vent, user.profileId);
		const talk = await talked([SAID]);
		replyWith([
			{ ...CORRECTING, session: 1 },
			{ ...CORRECTING, session: 2 },
		]);

		await user.root.mutation(internal.memory.items.enqueueExtraction, {
			sessionId: vent,
		});
		await extract(talk);

		const asked = model.calls[0]?.user ?? "";
		// The vent is session 1: its correction comes first, and is not kept.
		expect(asked.indexOf("Vent:")).toBeLessThan(asked.indexOf("Session 2"));
		expect(await texts()).toEqual([BROTHER]);
		const now = (await items()).find((i) => i.text === BROTHER);
		expect(now?.sessionId).toBe(talk);
	});
});
