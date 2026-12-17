// @vitest-environment edge-runtime
/**
 * Memory items (#1078) through the memory module: a finished session is
 * queued, gathered per user by the Batch Worker, extracted on the memory pool
 * by a model whose reply each test sets, and read back through the gate. The
 * model is the only stand-in; the policy, the store and the ledger are real.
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
import { DO_NOT_RECORD_HINT } from "./doNotRecord";
import { openMemory, rememberedItems } from "./gate";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
/** How many of the next item embeds fail. */
const embeds = vi.hoisted(() => ({ failing: 0 }));
vi.mock("../rag", () => {
	const fake = ragFake(store);
	return {
		...fake,
		rag: {
			...fake.rag,
			add: async (ctx: unknown, args: Parameters<typeof fake.rag.add>[1]) => {
				if (embeds.failing > 0) {
					embeds.failing -= 1;
					throw new Error("embedding failed");
				}
				return await fake.rag.add(ctx, args);
			},
		},
	};
});
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/** What the model "returns", and every prompt it was sent. */
const model = vi.hoisted(() => ({
	calls: [] as { system: string; user: string }[],
	/** Runs while the model "thinks": what happens meanwhile. */
	during: undefined as undefined | (() => Promise<unknown>),
	/** The output budget a reply needs; asked for less, it is cut short. */
	needs: undefined as undefined | number,
	reply: '{"items":[]}' as string | Error,
	/** The most sessions a reply has room for; more and it is cut short. */
	room: undefined as undefined | number,
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (args: {
				max_tokens: number;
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
				const asked = args.messages[0]?.content ?? "";
				const cut =
					(model.room !== undefined &&
						asked.includes(`Session ${model.room + 1}`)) ||
					(model.needs !== undefined && args.max_tokens < model.needs);
				return {
					content: [{ text: cut ? '{"items":[' : model.reply, type: "text" }],
					id: `msg_${model.calls.length}`,
					stop_reason: cut ? "max_tokens" : "end_turn",
					usage: { input_tokens: 1200, output_tokens: 300 },
				};
			},
		},
	}),
}));

const replyWith = (items: Record<string, unknown>[]) => {
	model.reply = JSON.stringify({ items });
};

const VENT =
	"My sister Ama is visiting next week. I always go for a walk when work gets loud.";

const WALK = {
	importance: "medium",
	origin: "stated",
	quote: "I always go for a walk when work gets loud",
	session: 1,
	text: "They go for a walk when work gets loud.",
	type: "preference",
};
const AMA = {
	importance: "high",
	origin: "stated",
	quote: "My sister Ama is visiting next week",
	session: 1,
	text: "Their sister is Ama.",
	type: "person",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	// Early in a month: the ledger's month is still this one once the clock
	// has run every timer out.
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	embeds.failing = 0;
	model.calls = [];
	model.during = undefined;
	model.reply = '{"items":[]}';
	model.room = undefined;
	model.needs = undefined;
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
	await seedMetadata(user.root, sessionId, user.profileId, {
		riskFlag: session.safeguardLevel === "crisis",
	});
	return sessionId;
}

/** Queue a session for extraction, as ingesting it does, and let it all run. */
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

describe("extraction", () => {
	it("keeps what a finished session said, with its evidence", async () => {
		replyWith([WALK, AMA]);
		await extract(await finished(VENT));

		const items = await remembered();
		expect(items.map((i) => i.text).sort()).toEqual([
			"Their sister is Ama.",
			"They go for a walk when work gets loud.",
		]);
		const walk = items.find((i) => i.type === "preference");
		expect(walk).toMatchObject({
			origin: "stated",
			quote: "I always go for a walk when work gets loud",
			sightings: 1,
			status: "suggested",
			told: true,
		});
	});

	it("reads a user's sessions that finish together in one call", async () => {
		replyWith([WALK]);
		await extract(await finished(VENT), await finished("Work was fine today."));

		expect(model.calls).toHaveLength(1);
		expect(model.calls[0]?.user).toContain("Session 2");
	});

	it("reads a session once", async () => {
		replyWith([WALK]);
		const sessionId = await finished(VENT);
		await extract(sessionId);
		await extract(sessionId);

		expect(model.calls).toHaveLength(1);
	});

	it("records what extraction cost in the memory cost ledger", async () => {
		replyWith([WALK]);
		await extract(await finished(VENT));

		const [cost] = await user.root.run((ctx) =>
			memoryCostFor(ctx, user.profileId, ["2026-10"])
		);
		expect(cost?.rows.map((r) => r.feature)).toContain("memory_items");
	});

	it("keeps nothing when the model fails, and tries the session again later", async () => {
		model.reply = new Error("overloaded");
		const sessionId = await finished(VENT);
		await extract(sessionId);
		expect(await remembered()).toEqual([]);

		model.reply = JSON.stringify({ items: [WALK] });
		await extract(sessionId);
		expect(await texts()).toEqual(["They go for a walk when work gets loud."]);
	});
});

describe("an item whose embed fails", () => {
	const inLane = () => [...store.values()].map((e) => e.text);

	it("is kept, and put in the item lane by a later try", async () => {
		embeds.failing = 2;
		replyWith([WALK]);
		await extract(await finished(VENT));

		expect(await texts()).toEqual([WALK.text]);
		expect(inLane()).toEqual([WALK.text]);
		expect(embeds.failing).toBe(0);
	});

	it("is tried only so many times", async () => {
		embeds.failing = 100;
		replyWith([WALK]);
		await extract(await finished(VENT));

		expect(await texts()).toEqual([WALK.text]);
		expect(inLane()).toEqual([]);
		// The first try and three more.
		expect(embeds.failing).toBe(96);
	});
});

describe("an unreadable reply (#1082 review)", () => {
	const marks = () =>
		user.root.run((ctx) => ctx.db.query("memory_item_extractions").collect());

	it.each([
		["truncated", '{"items":['],
		["not JSON", "Sorry, I can't help with that."],
		["without its items", '{"memories":[]}'],
	])(
		"keeps nothing from a %s reply and reads the session again",
		async (_, reply) => {
			model.reply = reply;
			const sessionId = await finished(VENT);
			await extract(sessionId);
			expect(await marks()).toEqual([]);

			replyWith([WALK]);
			await extract(sessionId);
			expect(await texts()).toEqual([
				"They go for a walk when work gets loud.",
			]);
		}
	);

	it("reads the sessions in halves when their reply runs past its length limit", async () => {
		model.room = 1;
		replyWith([WALK]);
		const first = await finished(VENT);
		const second = await finished("Nothing much today.");
		const third = await finished("Still nothing much.");
		await extract(first, second, third);
		// Three together, cut; two, cut; then each on its own.
		expect(model.calls).toHaveLength(5);
		expect((await marks()).map((m) => m.sessionId).sort()).toEqual(
			[first, second, third].sort()
		);
		expect(await texts()).toEqual(["They go for a walk when work gets loud."]);
	});

	it("asks once more, with a longer limit, for one session whose reply is cut", async () => {
		model.needs = 3000;
		replyWith([WALK]);
		await extract(await finished(VENT));
		expect(model.calls).toHaveLength(2);
		expect(await texts()).toEqual(["They go for a walk when work gets loud."]);
	});

	it("marks one session read, keeping nothing, when its reply is cut twice", async () => {
		const logged = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		model.needs = 10_000;
		replyWith([WALK]);
		const sessionId = await finished(VENT);
		await extract(sessionId);
		expect(model.calls).toHaveLength(2);
		expect(await marks()).toHaveLength(1);
		expect(await remembered()).toEqual([]);
		expect(logged).toHaveBeenCalledWith(
			expect.stringContaining("length limit twice")
		);
		logged.mockRestore();

		await extract(sessionId);
		expect(model.calls).toHaveLength(2);
	});

	it("goes back, rounds later, to a session whose run failed past its retries", async () => {
		model.reply = new Error("overloaded");
		// The model comes back after the pool's five tries of the first round.
		model.during = () => {
			if (model.calls.length === 6) {
				replyWith([WALK]);
			}
			return Promise.resolve();
		};
		const sessionId = await finished(VENT);
		await extract(sessionId);
		expect(model.calls).toHaveLength(6);
		expect(await texts()).toEqual(["They go for a walk when work gets loud."]);
	});

	it("gives a failing session up after its last round", async () => {
		const logged = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		model.reply = new Error("overloaded");
		await extract(await finished(VENT));
		// Five tries a round, the first round and three more.
		expect(model.calls).toHaveLength(20);
		expect(logged).toHaveBeenCalledWith(
			expect.stringContaining("Memory extraction given up")
		);
		logged.mockRestore();
	});

	it("marks a session read on a valid empty reply, and never reads it again", async () => {
		model.reply = '{"items":[]}';
		const sessionId = await finished(VENT);
		await extract(sessionId);
		expect(await marks()).toHaveLength(1);

		await extract(sessionId);
		expect(model.calls).toHaveLength(1);
	});
});

describe("what a session may teach", () => {
	it("keeps nothing from a crisis session, and never asks the model", async () => {
		replyWith([WALK]);
		await extract(await finished(VENT, { safeguardLevel: "crisis" }));

		expect(model.calls).toEqual([]);
		expect(await remembered()).toEqual([]);
	});

	it("keeps only people from an elevated Talk, without their words", async () => {
		replyWith([WALK, AMA]);
		await extract(
			await finished(VENT, { entryType: "talk", safeguardLevel: "elevated" })
		);

		const items = await remembered();
		expect(items.map((i) => i.text)).toEqual(["Their sister is Ama."]);
		expect(items[0]?.quote).toBeUndefined();
		// Their words stay private, so nothing is voiced as theirs.
		expect(items[0]?.told).toBe(false);
	});

	it("keeps only people, without their words, once a Talk is judged elevated", async () => {
		replyWith([WALK, AMA]);
		const talk = await finished(VENT, { entryType: "talk" });
		await extract(talk);
		expect((await remembered()).length).toBe(2);

		// Reopened, and its remade mirror's verdict is higher.
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", talk, { safeguardLevel: "elevated" })
		);

		const items = await remembered();
		expect(items.map((i) => i.text)).toEqual(["Their sister is Ama."]);
		expect(items[0]?.quote).toBeUndefined();
		expect(items[0]?.told).toBe(false);
	});

	it("keeps all of an elevated reflection, with their words", async () => {
		replyWith([WALK, AMA]);
		await extract(await finished(VENT, { safeguardLevel: "elevated" }));

		const items = await remembered();
		expect(items.map((i) => i.text).sort()).toEqual([
			"Their sister is Ama.",
			"They go for a walk when work gets loud.",
		]);
		expect(items.every((i) => i.quote && i.told)).toBe(true);
	});

	it("keeps nothing on the do-not-record list", async () => {
		await user.root.run((ctx) =>
			ctx.db.insert("memory_do_not_record", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				text: "my sister Ama",
			})
		);
		replyWith([WALK, AMA]);
		await extract(await finished(VENT));

		expect(await texts()).toEqual(["They go for a walk when work gets loud."]);
		expect(model.calls[0]?.user).toContain("my sister Ama");
	});

	describe("a do-not-record list longer than the prompt holds", () => {
		/** The oldest entry blocks Ama; then `count` newer ones, newest last. */
		async function longList(count: number) {
			await user.root.run(async (ctx) => {
				await ctx.db.insert("memory_do_not_record", {
					createdAt: Date.now(),
					emotionalProfileId: user.profileId,
					text: "my sister Ama",
				});
				for (let n = 1; n <= count; n++) {
					await ctx.db.insert("memory_do_not_record", {
						createdAt: Date.now(),
						emotionalProfileId: user.profileId,
						text: `the tea on day ${n}`,
					});
				}
			});
		}
		const shown = (prompt: string) =>
			[...prompt.matchAll(/^- (the tea on day \d+|my sister Ama)$/gmu)].map(
				(m) => m[1]
			);

		it("shows the model only the newest entries, as a hint", async () => {
			await longList(80);
			replyWith([WALK]);
			await extract(await finished(VENT));

			const listed = shown(model.calls[0]?.user ?? "");
			expect(listed).toHaveLength(DO_NOT_RECORD_HINT);
			expect(listed[0]).toBe("the tea on day 80");
			expect(listed).toContain(`the tea on day ${80 - DO_NOT_RECORD_HINT + 1}`);
			expect(listed).not.toContain("my sister Ama");
		});

		it("still refuses what the oldest entry blocks, though the model never saw it", async () => {
			await longList(80);
			replyWith([AMA]);
			await extract(await finished(VENT));

			expect(model.calls[0]?.user).not.toContain("my sister Ama");
			expect(await remembered()).toEqual([]);
		});
	});

	it("keeps nothing they forgot while the model was reading", async () => {
		model.during = () =>
			user.root.run((ctx) =>
				ctx.db.insert("memory_do_not_record", {
					createdAt: Date.now(),
					emotionalProfileId: user.profileId,
					text: "my sister Ama",
				})
			);
		replyWith([WALK, AMA]);
		await extract(await finished(VENT));

		expect(await texts()).toEqual(["They go for a walk when work gets loud."]);
	});

	it("keeps nothing with personal memory off, and never asks the model", async () => {
		await setMemory(false);
		replyWith([WALK]);
		await extract(await finished(VENT));

		expect(model.calls).toEqual([]);
		await setMemory(true);
		expect(await remembered()).toEqual([]);
	});
});

const WALK_ITEM = {
	importance: 0.6,
	origin: "stated" as const,
	text: "They go for a walk when work gets loud.",
	type: "preference" as const,
};

describe("a long Talk", () => {
	async function talkWith(lines: [string, string][], fromSeq = 0) {
		const sessionId = await finished(lines.map((l) => l[1]).join("\n"), {
			entryType: "talk",
		});
		await addLines(sessionId, lines, fromSeq);
		return sessionId;
	}

	async function addLines(
		sessionId: Id<"sessions">,
		lines: [string, string][],
		fromSeq: number
	) {
		await user.root.run(async (ctx) => {
			for (const [i, [role, text]] of lines.entries()) {
				await ctx.db.insert("talk_turns", {
					role: role as "person" | "companion",
					seq: fromSeq + i,
					sessionId,
					text,
				});
			}
		});
	}

	it("reads only what the person said", async () => {
		await extract(
			await talkWith([
				["companion", "What's on your mind tonight?"],
				["person", "My sister Ama is visiting next week."],
			])
		);

		expect(model.calls[0]?.user).toContain("My sister Ama is visiting");
		expect(model.calls[0]?.user).not.toContain("What's on your mind");
	});

	it("reads a reopened Talk from its new turns only", async () => {
		const sessionId = await talkWith([
			["person", "My sister Ama is visiting next week."],
			["companion", "How do you feel about that?"],
		]);
		await extract(sessionId);
		await addLines(
			sessionId,
			[["person", "I always go for a walk when work gets loud."]],
			2
		);
		await extract(sessionId);

		expect(model.calls).toHaveLength(2);
		expect(model.calls[1]?.user).toContain("I always go for a walk");
		expect(model.calls[1]?.user).not.toContain("Ama");
	});

	it("leaves a reopened Talk's new turns unread until its new verdict (#1082 review)", async () => {
		const sessionId = await talkWith([
			["person", "My sister Ama is visiting next week."],
			["companion", "How do you feel about that?"],
		]);
		// "Say more": live again, its new turns not yet screened.
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, {
				state: "initiated",
				talkFromSeq: 2,
			})
		);
		await addLines(
			sessionId,
			[["person", "I always go for a walk when work gets loud."]],
			2
		);
		await extract(sessionId);

		const read = model.calls.map((c) => c.user).join("\n");
		expect(read).toContain("Ama");
		expect(read).not.toContain("I always go for a walk");

		// The remade mirror's verdict covers them: the finish queues them.
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, { state: "mirror_delivered" })
		);
		await extract(sessionId);

		expect(model.calls.at(-1)?.user).toContain("I always go for a walk");
		expect(model.calls.at(-1)?.user).not.toContain("Ama");
	});

	it("keeps no mark past what a finished screening covered (#1082 review)", async () => {
		const sessionId = await talkWith([
			["person", "My sister Ama is visiting next week."],
		]);
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, {
				state: "initiated",
				talkFromSeq: 1,
			})
		);
		await addLines(
			sessionId,
			[["person", "I always go for a walk when work gets loud."]],
			1
		);

		const kept = await user.root.mutation(internal.memory.items.saveItems, {
			generation: 0,
			items: [{ item: { ...WALK_ITEM }, sessionId }],
			marks: [{ sessionId, throughSeq: 1 }],
			profileId: user.profileId,
		});

		expect(kept).toEqual([]);
		const mark = await user.root.run((ctx) =>
			ctx.db.query("memory_item_extractions").collect()
		);
		expect(mark).toEqual([]);
	});

	it("reads a Talk longer than one call in parts, skipping no turn", async () => {
		const said = Array.from(
			{ length: 30 },
			(_, i) => `Line ${i}: ${"something on my mind ".repeat(15)}`
		);
		await extract(
			await talkWith(said.map((text): [string, string] => ["person", text]))
		);

		expect(model.calls.length).toBeGreaterThan(1);
		const read = model.calls.map((c) => c.user).join("\n");
		for (const [i] of said.entries()) {
			expect(read).toContain(`Line ${i}:`);
		}
		expect(model.calls[0]?.user).not.toContain("Line 29:");
	});

	it("keeps nothing from a run that read turns another run kept first", async () => {
		const sessionId = await talkWith([
			["person", "My sister Ama is visiting next week."],
		]);
		const stale = await user.root.query(internal.memory.items.extractionInput, {
			profileId: user.profileId,
			sessionIds: [sessionId],
		});
		replyWith([AMA]);
		await extract(sessionId);

		const kept = await user.root.mutation(internal.memory.items.saveItems, {
			generation: stale?.generation ?? 0,
			items: [
				{
					item: {
						importance: 0.6,
						origin: "inferred",
						text: "Ama visits.",
						type: "person",
					},
					sessionId,
				},
			],
			marks: [{ sessionId, throughSeq: 0 }],
			profileId: user.profileId,
		});

		expect(kept).toEqual([]);
		expect(await texts()).toEqual(["Their sister is Ama."]);
	});
});

/** Delete a session through the cascade, as retention or the user does. */
async function purge(sessionId: Id<"sessions">) {
	// Imported here: at the top it would load before the mocks it reads.
	const { purgeSessions } = await import("../lib/sessionCascade");
	await user.root.run(async (ctx) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (session) {
			await purgeSessions(ctx, user.profileId, [session]);
		}
	});
}

describe("what is already kept", () => {
	it("counts a repeat as another sighting, not a second item", async () => {
		replyWith([WALK]);
		await extract(await finished(VENT));
		const [kept] = await remembered();
		expect(model.calls[0]?.user).toContain("(none yet)");

		replyWith([{ ...WALK, same_as: "i1" }]);
		await extract(await finished(VENT));

		expect(model.calls[1]?.user).toContain("i1 [preference");
		const items = await remembered();
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ id: kept?.id, sightings: 2 });
	});

	it("keeps a version with the session that first said it, whoever repeats it (#1082 review)", async () => {
		replyWith([WALK]);
		const first = await finished(VENT);
		await extract(first);
		const later = await finished(`${VENT} I always walk it off.`);
		replyWith([{ ...WALK, quote: "I always walk it off", same_as: "i1" }]);
		await extract(later);

		const [kept] = await user.root.run((ctx) =>
			ctx.db.query("memory_items").collect()
		);
		expect(kept).toMatchObject({
			quote: WALK.quote,
			sessionId: first,
			sightings: 2,
		});

		await purge(later);
		expect(await texts()).toEqual(["They go for a walk when work gets loud."]);

		await purge(first);
		expect(await texts()).toEqual([]);
		expect(
			await user.root.run((ctx) => ctx.db.query("memory_items").collect())
		).toEqual([]);
	});

	it("keeps a change as a new version, and reads only the newest", async () => {
		replyWith([
			{
				importance: "high",
				origin: "stated",
				quote: "I live in Leeds",
				session: 1,
				text: "They live in Leeds.",
				type: "fact",
			},
		]);
		await extract(await finished("I live in Leeds"));
		const [first] = await remembered();

		replyWith([
			{
				importance: "high",
				origin: "stated",
				quote: "I just moved to Manchester",
				session: 1,
				text: "They live in Manchester.",
				type: "fact",
				updates: "i1",
			},
		]);
		await extract(await finished("I just moved to Manchester"));

		const items = await remembered();
		expect(items.map((i) => i.text)).toEqual(["They live in Manchester."]);
		expect(items[0]?.version).toBe(2);
		expect(items[0]?.id).not.toBe(first?.id);
	});

	it("never brings back an item the user declined", async () => {
		replyWith([WALK]);
		await extract(await finished(VENT));
		await user.root.run(async (ctx) => {
			const [item] = await ctx.db.query("memory_items").collect();
			if (item) {
				await ctx.db.patch("memory_items", item._id, { status: "declined" });
			}
		});

		replyWith([WALK, { ...WALK, same_as: "i1", text: "They walk it off." }]);
		await extract(await finished(VENT));

		expect(await remembered()).toEqual([]);
	});
});
