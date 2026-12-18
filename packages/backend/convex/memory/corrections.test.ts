// @vitest-environment edge-runtime
/**
 * Correcting memory by talking (#1082) through the memory module: a user's
 * words in a vent or a Talk are read for corrections of what Xolace keeps, by
 * a model whose reply each test sets, and what is kept is read back through
 * the gate. The model is the only stand-in; the policy, the store, the item
 * lane and the ledger are real.
 */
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
import { itemKey } from "./items";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
/** Whether the user has Xolace Plus: the correction read is tiered. */
const tier = vi.hoisted(() => ({ plus: false }));
vi.mock("../revenuecat", () => revenuecatMock(() => tier.plus));

/** What the model "returns", and every prompt it was sent. */
const model = vi.hoisted(() => ({
	calls: [] as { system: string; user: string }[],
	/** Runs while the model "thinks": what happens meanwhile. */
	during: undefined as undefined | (() => Promise<unknown>),
	reply: '{"corrections":[]}' as string | Error,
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
				if (model.reply instanceof Error) {
					throw model.reply;
				}
				return {
					content: [{ text: model.reply, type: "text" }],
					id: `msg_${model.calls.length}`,
					usage: { input_tokens: 600, output_tokens: 80 },
				};
			},
		},
	}),
}));

const correctWith = (corrections: Record<string, unknown>[]) => {
	model.reply = JSON.stringify({ corrections });
};

const SAID = "It was my brother who shouted at me at Christmas, not my dad.";

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.calls = [];
	model.during = undefined;
	model.reply = '{"corrections":[]}';
	tier.plus = false;
	user = await asNewUser();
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
	await seedMetadata(user.root, sessionId, user.profileId, {
		riskFlag: session.safeguardLevel === "crisis",
	});
	return sessionId;
}

/** An item kept from an earlier session, as extraction leaves it. */
async function kept(
	item: Pick<Doc<"memory_items">, "text" | "type"> &
		Partial<Doc<"memory_items">>
): Promise<Id<"memory_items">> {
	const sessionId = await finished(item.quote ?? item.text);
	return await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			version: 1,
			...item,
		})
	);
}

/** Say something in a new session and let memory read it for corrections. */
async function say(
	words: string,
	session: Partial<Doc<"sessions">> = {}
): Promise<{ was: string; now: string }[]> {
	const sessionId = await finished(words, session);
	const corrected = await user.root.action(
		internal.memory.corrections.correct,
		{ sessionId, words }
	);
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	return corrected;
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

const texts = async () => (await remembered()).map((i) => i.text).sort();

async function setMemory(on: boolean) {
	await user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!prefs) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			personalMemoryEnabled: on,
		});
	});
}

describe("a stated correction", () => {
	it("makes a new version of the matching fact, and readers see only it", async () => {
		const dad = await kept({
			quote: "my dad shouted at me at Christmas",
			text: "Their dad shouted at them at Christmas.",
			type: "fact",
		});
		correctWith([
			{
				quote: "It was my brother who shouted at me at Christmas, not my dad",
				ref: "i1",
				text: "Their brother shouted at them at Christmas.",
			},
		]);

		const corrected = await say(SAID);

		expect(corrected).toEqual([
			{
				now: "Their brother shouted at them at Christmas.",
				was: "Their dad shouted at them at Christmas.",
			},
		]);
		const items = await remembered();
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			origin: "stated",
			status: "confirmed",
			text: "Their brother shouted at them at Christmas.",
			told: true,
			version: 2,
		});
		expect(items[0]?.id).not.toBe(dad);
	});
});

describe("the read, by tier", () => {
	const DAD_ITEM = {
		quote: "my dad shouted at me at Christmas",
		text: "Their dad shouted at them at Christmas.",
		type: "fact" as const,
	};
	// No cue in it: it reads like news, not a correction.
	const PLAIN = "My brother shouted at me at Christmas.";
	const ledger = async () =>
		(
			await user.root.run((ctx) =>
				memoryCostFor(ctx, user.profileId, ["2026-10"])
			)
		)[0]?.rows.map((r) => r.feature) ?? [];

	it("reads Xolace Plus's words for corrections even with no cue in them", async () => {
		tier.plus = true;
		await kept(DAD_ITEM);
		correctWith([
			{
				quote: "My brother shouted at me at Christmas",
				ref: "i1",
				text: "Their brother shouted at them at Christmas.",
			},
		]);

		await say(PLAIN);

		expect(model.calls).toHaveLength(1);
		expect(await texts()).toEqual([
			"Their brother shouted at them at Christmas.",
		]);
		expect(await ledger()).toContain("memory_corrections");
	});

	it("never reads a free user's words with no cue in them, nor records a call", async () => {
		await kept(DAD_ITEM);

		await say(PLAIN);

		expect(model.calls).toEqual([]);
		expect(await ledger()).not.toContain("memory_corrections");
		expect(await texts()).toEqual([DAD_ITEM.text]);
	});

	it("reads a free user's words that sound like a correction, and keeps it as before", async () => {
		await kept(DAD_ITEM);
		correctWith([
			{
				quote: "It was my brother who shouted at me at Christmas, not my dad",
				ref: "i1",
				text: "Their brother shouted at them at Christmas.",
			},
		]);

		await say(SAID);

		expect(model.calls).toHaveLength(1);
		expect(await texts()).toEqual([
			"Their brother shouted at them at Christmas.",
		]);
	});
});

describe("feelings and moods", () => {
	it("never corrects how they felt: two sad Sundays never contradict each other", async () => {
		await kept({
			quote: "Sunday evenings always feel heavy",
			text: "Sunday evenings feel heavy to them.",
			type: "fact",
		});
		correctWith([
			{
				quote: "this Sunday actually felt fine",
				ref: "i1",
				text: "Sunday evenings feel fine to them.",
			},
		]);

		const corrected = await say("This Sunday actually felt fine, not heavy.");

		expect(corrected).toEqual([]);
		// Not even asked: a feeling is no item a correction may change.
		expect(model.calls).toEqual([]);
		expect(await texts()).toEqual(["Sunday evenings feel heavy to them."]);
	});

	it.each([
		["Sundays are hard for them.", "Sundays are fine for them."],
		[
			"Mondays at work are rough for them.",
			"Mondays at work are easy for them.",
		],
		[
			"Their first year at uni was awful.",
			"Their first year at uni was great.",
		],
		[
			"They are struggling at their new job.",
			"They are settled at their new job.",
		],
	])("never corrects a hard time either: %s", async (text, now) => {
		await kept({ quote: "it is what it is", text, type: "fact" });
		correctWith([{ quote: "actually it is fine", ref: "i1", text: now }]);

		expect(await say("Actually it is fine now.")).toEqual([]);
		expect(model.calls).toEqual([]);
		expect(await texts()).toEqual([text]);
	});

	it("never turns a fact into a mood", async () => {
		await kept({
			quote: "my dad shouted at me at Christmas",
			text: "Their dad shouted at them at Christmas.",
			type: "fact",
		});
		correctWith([
			{
				quote: "not my dad, I was just sad",
				ref: "i1",
				text: "They were sad at Christmas.",
			},
		]);

		expect(await say("It's not my dad, I was just sad that day.")).toEqual([]);
		expect(await texts()).toEqual(["Their dad shouted at them at Christmas."]);
	});
});

describe("what extraction keeps", () => {
	it("never takes a new mood for a change to an old one", async () => {
		const heavy = await kept({
			quote: "Sunday evenings always feel heavy",
			text: "Sunday evenings feel heavy to them.",
			type: "fact",
		});
		const sessionId = await finished("This Sunday felt lighter.");

		await user.root.mutation(internal.memory.items.saveItems, {
			generation: 0,
			items: [
				{
					item: {
						importance: 0.6,
						origin: "stated",
						quote: "This Sunday felt lighter",
						text: "Sunday evenings feel lighter to them.",
						type: "fact",
						updates: heavy,
					},
					sessionId,
				},
			],
			marks: [{ sessionId }],
			profileId: user.profileId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await texts()).toEqual([
			"Sunday evenings feel heavy to them.",
			"Sunday evenings feel lighter to them.",
		]);
	});
});

describe("what a correction may rest on", () => {
	const DAD = {
		quote: "my dad shouted at me at Christmas",
		text: "Their dad shouted at them at Christmas.",
		type: "fact" as const,
	};
	const BROTHER = {
		quote: "It was my brother who shouted at me at Christmas, not my dad",
		ref: "i1",
		text: "Their brother shouted at them at Christmas.",
	};

	it("moves the item lane to the new version", async () => {
		const dad = await kept(DAD);
		store.set(`${user.profileId}|${itemKey(dad)}`, {
			filterValues: [{ name: "status", value: "item" }],
			key: itemKey(dad),
			namespace: user.profileId,
			text: DAD.text,
		});
		correctWith([BROTHER]);

		await say(SAID);

		const [now] = await remembered();
		const lane = [...store.keys()].filter((k) => k.includes("|item:"));
		expect(lane).toEqual([`${user.profileId}|${itemKey(now?.id ?? dad)}`]);
	});

	it("records the read in the memory cost ledger", async () => {
		await kept(DAD);
		correctWith([BROTHER]);
		await say(SAID);

		const [cost] = await user.root.run((ctx) =>
			memoryCostFor(ctx, user.profileId, ["2026-10"])
		);
		expect(cost?.rows.map((r) => r.feature)).toContain("memory_corrections");
	});

	it("never rests on words they did not say", async () => {
		await kept(DAD);
		correctWith([{ ...BROTHER, quote: "my brother did it" }]);

		expect(await say(SAID)).toEqual([]);
		expect(await texts()).toEqual([DAD.text]);
	});

	it("changes nothing from a crisis session, and never asks the model", async () => {
		await kept(DAD);
		correctWith([BROTHER]);

		expect(await say(SAID, { safeguardLevel: "crisis" })).toEqual([]);
		expect(model.calls).toEqual([]);
		expect(await texts()).toEqual([DAD.text]);
	});

	it("changes nothing from an elevated Talk, whose words stay private", async () => {
		await kept(DAD);
		correctWith([BROTHER]);

		expect(
			await say(SAID, { entryType: "talk", safeguardLevel: "elevated" })
		).toEqual([]);
		expect(await texts()).toEqual([DAD.text]);
	});

	it("changes nothing with personal memory off, and never asks the model", async () => {
		await kept(DAD);
		await setMemory(false);
		correctWith([BROTHER]);

		expect(await say(SAID)).toEqual([]);
		expect(model.calls).toEqual([]);
	});

	it("never brings back what is on their do-not-record list", async () => {
		await kept(DAD);
		await user.root.run((ctx) =>
			ctx.db.insert("memory_do_not_record", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				text: "my brother",
			})
		);
		correctWith([BROTHER]);

		expect(await say(SAID)).toEqual([]);
		expect(await texts()).toEqual([DAD.text]);
	});

	it("never brings back a forgotten item's sentence, though their quote had other words", async () => {
		await kept(DAD);
		await user.root.run((ctx) =>
			ctx.db.insert("memory_do_not_record", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				itemText: BROTHER.text,
				text: "my brother lost his temper last winter",
			})
		);
		correctWith([BROTHER]);

		expect(await say(SAID)).toEqual([]);
		expect(await texts()).toEqual([DAD.text]);
	});

	it("never keeps a correction to what they forgot while the model was reading", async () => {
		await kept(DAD);
		correctWith([BROTHER]);
		model.during = () =>
			user.root.run((ctx) =>
				ctx.db.insert("memory_do_not_record", {
					createdAt: Date.now(),
					emotionalProfileId: user.profileId,
					text: "my brother",
				})
			);

		expect(await say(SAID)).toEqual([]);
		expect(await texts()).toEqual([DAD.text]);
	});

	it("leaves an item already corrected elsewhere alone", async () => {
		const dad = await kept(DAD);
		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", dad, { latest: false })
		);
		const input = { generation: 0, profileId: user.profileId };
		const sessionId = await finished(SAID);

		const changed = await user.root.mutation(
			internal.memory.items.applyCorrections,
			{
				...input,
				corrections: [{ id: dad, quote: BROTHER.quote, text: BROTHER.text }],
				sessionId,
			}
		);

		expect(changed).toEqual([]);
	});
});

describe("a correction's session, deleted", () => {
	it("gives the chain back its previous version, in the item lane too", async () => {
		// Seen again lately: the item rests on a recent session.
		await kept({
			quote: "my dad shouted at me at Christmas",
			text: "Their dad shouted at them at Christmas.",
			type: "fact",
		});
		correctWith([
			{
				quote: "It was my brother who shouted at me at Christmas, not my dad",
				ref: "i1",
				text: "Their brother shouted at them at Christmas.",
			},
		]);
		// The correction rests on a session past their retention.
		await say(SAID, { createdAt: Date.now() - 400 * DAY });
		await keepFor("6_months");

		await user.root.mutation(internal.jobs.dataRetention.enforce, {
			tier: "6_months",
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		const items = await remembered();
		expect(items.map((i) => [i.text, i.version])).toEqual([
			["Their dad shouted at them at Christmas.", 1],
		]);
		const lane = [...store.keys()].filter((k) => k.includes("|item:"));
		expect(lane).toEqual([
			`${user.profileId}|${itemKey(items[0]?.id ?? ("" as Id<"memory_items">))}`,
		]);
	});
});

const DAY = 24 * 60 * 60 * 1000;

async function keepFor(retention: "6_months") {
	await user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				dataRetentionPreference: retention,
			});
		}
	});
}
