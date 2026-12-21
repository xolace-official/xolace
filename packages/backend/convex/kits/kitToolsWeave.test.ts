// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { itemKey, kitToolLaneOf } from "../memory/items";
import { queueKitToolLane } from "../memory/tools";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";

/**
 * Kit tools beside their own (#1250): the tool lane, a check-in's sheet and
 * fitting tools, Talk's tool block, and what a lock screen may say of one.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

const NOW = Date.UTC(2026, 11, 20, 12);

beforeEach(() => {
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const EXAM_ITEMS = [
	{
		action: { kind: "timer" as const, minutes: 10 },
		howToTell: "You can start the next page",
		kind: "plain" as const,
		name: "Ten minutes away",
		steps: ["Walk round the block"],
		whenToUse: "When revision stops going in",
	},
	{
		howToTell: "You feel steadier",
		kind: "plain" as const,
		name: "Cold water",
		steps: ["Splash your face"],
		whenToUse: "When panic spikes in the exam hall",
	},
	{
		howToTell: "Your jaw unclenches",
		kind: "plain" as const,
		name: "Three slow breaths",
		steps: ["In for four, out for six"],
		whenToUse: "Before you walk into the exam",
	},
];

const SUNDAY_ITEMS = [
	{
		howToTell: "The dread eases",
		kind: "plain" as const,
		name: "Plan Monday's first hour",
		steps: ["Write the first task down"],
		whenToUse: "When Sunday evening dread creeps in",
	},
	{
		howToTell: "You're laughing",
		kind: "plain" as const,
		name: "Call a friend",
		steps: ["Pick someone easy"],
		whenToUse: "When the weekend feels lonely",
	},
	{
		howToTell: "You slept",
		kind: "plain" as const,
		name: "Phone in the other room",
		steps: ["Charge it in the kitchen"],
		whenToUse: "When you can't stop scrolling at night",
	},
];

async function seedKit(
	u: SeededUser,
	name = "Exam night, sorted",
	items: typeof EXAM_ITEMS | typeof SUNDAY_ITEMS = EXAM_ITEMS,
	needs = [{ label: "Exams", slug: "exams" }]
) {
	return await u.root.mutation(internal.kits.seed.seedTeamKit, {
		coverKey: "dawn",
		forWhen: "The night before an exam",
		items,
		name,
		needs,
		section: { line: "What helps", title: "Kits for exam season" },
	});
}

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

async function install(u: SeededUser, kitId: Id<"kits">) {
	const added = await u.t.mutation(api.kits.install.add, {
		kitId,
		source: "shelf",
	});
	if (!added.ok) {
		throw new Error("couldn't add the kit");
	}
	await settle(u);
	const row = await u.root.run((ctx) =>
		ctx.db.get("kit_installs", added.installId)
	);
	if (!row) {
		throw new Error("no install");
	}
	return row;
}

const toolOf = (copy: Doc<"kit_installs">, i: number) => {
	const entry = copy.items[i];
	if (!entry) {
		throw new Error("no such item");
	}
	return entry.toolId;
};

/** The tool-lane entries held for these tools. */
const laneFor = (u: SeededUser, ids: Id<"memory_items">[]) =>
	ids.map((id) => store.get(`${u.profileId}|${itemKey(id)}`) ?? null);

async function ownTool(u: SeededUser, text: string, whenToUse: string) {
	const id = await u.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: u.profileId,
			importance: 0.6,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			sightings: 1,
			source: { kind: "user" },
			status: "confirmed",
			text,
			tool: { name: text, steps: ["Go"], whenToUse },
			type: "tool",
			version: 1,
		})
	);
	store.set(`${u.profileId}|${itemKey(id)}`, {
		filterValues: [
			{ name: "granularLabel", value: "tool" },
			{ name: "status", value: "item" },
		],
		key: itemKey(id),
		namespace: u.profileId,
		text: `${text} ${whenToUse}`,
	});
	return id;
}

const memory = async (u: SeededUser, on: boolean) => {
	await u.t.mutation(api.preferences.update, { personalMemoryEnabled: on });
	await settle(u);
};

describe("the tool lane", () => {
	it("holds each added kit tool, keeps it with memory off, and loses it with the kit", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const ids = copy.items.map((i) => i.toolId);

		expect(laneFor(u, ids)).toEqual([
			expect.objectContaining({
				filterValues: expect.arrayContaining([
					{ name: "granularLabel", value: "tool" },
				]),
				text: "Ten minutes away When revision stops going in",
			}),
			expect.objectContaining({ key: itemKey(toolOf(copy, 1)) }),
			expect.objectContaining({ key: itemKey(toolOf(copy, 2)) }),
		]);

		await memory(u, false);
		expect(laneFor(u, ids).every(Boolean)).toBe(true);

		await u.t.mutation(api.kits.install.uninstall, { installId: copy._id });
		await settle(u);
		expect(laneFor(u, ids)).toEqual([null, null, null]);
	});

	it("is backfilled for kits added before, skipping a removed item, and a rerun adds nothing twice", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		await u.t.mutation(api.kits.install.removeItem, {
			installId: copy._id,
			itemKey: copy.items[2]?.itemKey ?? "",
		});
		await settle(u);
		store.clear();

		const backfill = async () => {
			await u.root.run(async (ctx) => {
				const row = await ctx.db.get("kit_installs", copy._id);
				if (row) {
					await queueKitToolLane(
						ctx,
						row.emotionalProfileId,
						await kitToolLaneOf(ctx, row)
					);
				}
			});
			await settle(u);
		};

		await backfill();
		const lane = laneFor(
			u,
			copy.items.map((i) => i.toolId)
		);
		expect(lane.map(Boolean)).toEqual([true, true, false]);
		const held = store.size;

		await backfill();
		expect(store.size).toBe(held);
	});
});

const cardFor = (u: SeededUser, fields: Partial<Doc<"follow_up_cards">>) =>
	u.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: u.profileId,
			escalationDerived: false,
			status: "shown",
			tier: "standard",
			workflowId: "wf1" as WorkflowId,
			...fields,
		})
	);

async function fitted(u: SeededUser, cardId: Id<"follow_up_cards">) {
	await u.root.action(internal.followUps.nextStep.fit, { cardId });
	return (await u.root.run((ctx) => ctx.db.get("follow_up_cards", cardId)))
		?.fittingTools;
}

describe("a check-in's tools", () => {
	it("an event check-in before any outcome fits a kit tool first, and its sheet names the kit", async () => {
		const u = await asNewUser();
		await ownTool(u, "A run", "When work gets loud");
		const copy = await install(u, await seedKit(u));
		const timer = toolOf(copy, 0);
		const cardId = await cardFor(u, {
			cardText: "The exam's tomorrow and revision stops going in.",
			origin: "event_check_in",
		});

		expect((await fitted(u, cardId))?.[0]).toBe(timer);
		expect(
			await u.t.query(api.followUps.nextStep.get, {
				answer: "heavier",
				cardId,
			})
		).toEqual({
			tool: {
				askedAbout: false,
				howToTell: "You can start the next page",
				id: timer,
				kit: { name: "Exam night, sorted" },
				name: "Ten minutes away",
				steps: ["Walk round the block"],
				whenToUse: "When revision stops going in",
			},
		});
	});

	it("an anticipated moment's check-in fits a kit tool too, before any outcome", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const cardId = await cardFor(u, {
			cardText: "Panic spikes in the exam hall tomorrow.",
			checkInKind: "moment",
			origin: "event_check_in",
		});

		expect(await fitted(u, cardId)).toContain(toolOf(copy, 1));
	});

	it("ranks a kit tool by fit × weight, from a confirmed tool's weight", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const timer = toolOf(copy, 0);
		const own = await ownTool(
			u,
			"Ten minutes outside",
			"When revision stops going in"
		);
		const cardId = await cardFor(u, {
			cardText: "Revision stops going in.",
			origin: "event_check_in",
		});

		await u.root.run((ctx) =>
			ctx.db.patch("memory_items", own, { importance: 0.3 })
		);
		expect((await fitted(u, cardId))?.slice(0, 2)).toEqual([timer, own]);

		await u.root.run(async (ctx) => {
			await ctx.db.patch("memory_items", own, { importance: 0.9 });
			await ctx.db.patch("follow_up_cards", cardId, {
				fittingTools: undefined,
			});
		});
		expect((await fitted(u, cardId))?.slice(0, 2)).toEqual([own, timer]);
	});

	it("offers no kit tool, and I'll do it starts none, with kits switched off", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const timer = toolOf(copy, 0);
		const cardId = await cardFor(u, {
			cardText: "Revision stops going in.",
			origin: "event_check_in",
		});
		await fitted(u, cardId);
		await u.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", cardId, {
				resolvedAt: Date.now(),
				status: "resolved",
			})
		);

		vi.stubEnv("KITS_ENABLED", "false");
		expect(
			await u.t.query(api.followUps.nextStep.get, {
				answer: "heavier",
				cardId,
			})
		).toBeNull();
		expect(
			await u.t.mutation(api.followUps.nextStep.startTool, {
				cardId,
				toolId: timer,
			})
		).toBe("refused");

		vi.unstubAllEnvs();
		expect(
			await u.t.mutation(api.followUps.nextStep.startTool, {
				cardId,
				toolId: timer,
			})
		).toBe("started");
	});
});

const TALK_KEY = "talk-key";

async function liveTalk(u: SeededUser, fields: Partial<Doc<"sessions">> = {}) {
	return await seedSession(u.root, u.profileId, {
		state: "initiated",
		talkKey: TALK_KEY,
		talkMemoryGeneration: 0,
		talkRecall: { lines: [], surfaced: [] },
		...fields,
	});
}

async function said(u: SeededUser, sessionId: Id<"sessions">, query: string) {
	await u.root.action(internal.talk.remember.recall, { query, sessionId });
	return (
		(await u.root.query(internal.talk.remember.forTurn, {
			now: Date.now(),
			sessionId,
			talkKey: TALK_KEY,
		})) ?? null
	)?.recall;
}

const TIMER_LINE =
	'Ten minutes away: When revision stops going in (from "Exam night, sorted", a support kit they installed)';

describe("Talk's tool block", () => {
	it("names a fitting kit item by its kit, never its maker, beside their own", async () => {
		const u = await asNewUser();
		await install(u, await seedKit(u));
		await ownTool(u, "A run round the park", "When revision stops going in");
		const talk = await liveTalk(u);

		const recall = await said(
			u,
			talk,
			"revision stops going in, I need ten minutes away"
		);

		expect(recall).toContain("Things they have for moments like this one");
		expect(recall).toContain(TIMER_LINE);
		expect(recall).toContain(
			"A run round the park: When revision stops going in (their own)"
		);
		expect(recall).toContain("never who made the kit");
		expect(recall).toContain(
			"Bring up a kit item at most once in this conversation"
		);
	});

	it("shows none in elevated or crisis Talk", async () => {
		const u = await asNewUser();
		await install(u, await seedKit(u));
		const talk = await liveTalk(u);
		await said(u, talk, "revision stops going in, I need ten minutes away");

		await u.root.run((ctx) =>
			ctx.db.patch("sessions", talk, {
				talkSafety: {
					level: "elevated",
					triggerConfidence: 0.8,
					triggerEvidence: "",
					triggerType: "implicit_risk_language",
				},
			})
		);
		expect(
			await said(u, talk, "revision stops going in, I need ten minutes away")
		).not.toContain("Things they have");
		const held = await u.root.run((ctx) => ctx.db.get("sessions", talk));
		expect(held?.talkRecall?.tools).toEqual([]);
	});

	it("shows one kit item a conversation, and none of another kit after it", async () => {
		const u = await asNewUser();
		const exams = await install(u, await seedKit(u));
		await install(
			u,
			await seedKit(u, "Sunday scaries", SUNDAY_ITEMS, [
				{ label: "Sunday dread", slug: "sunday-dread" },
			])
		);
		const sunday = "Sunday evening dread creeps in, plan monday first hour";
		expect(await said(u, await liveTalk(u), sunday)).toContain(
			"Plan Monday's first hour"
		);
		const talk = await liveTalk(u);

		expect(
			await said(u, talk, "revision stops going in, I need ten minutes away")
		).toContain(TIMER_LINE);
		expect(await said(u, talk, sunday)).not.toContain(
			"Plan Monday's first hour"
		);
		const held = await u.root.run((ctx) => ctx.db.get("sessions", talk));
		expect(held?.talkRecall?.kitTool).toBe(toolOf(exams, 0));
	});

	it("shows no kit item with kits switched off, and nothing with memory off", async () => {
		const u = await asNewUser();
		await install(u, await seedKit(u));
		const talk = await liveTalk(u);
		await said(u, talk, "revision stops going in, I need ten minutes away");

		vi.stubEnv("KITS_ENABLED", "false");
		const read = () =>
			u.root.query(internal.talk.remember.forTurn, {
				now: Date.now(),
				sessionId: talk,
				talkKey: TALK_KEY,
			});
		expect((await read())?.recall).not.toContain("Ten minutes away");
		vi.unstubAllEnvs();
		expect((await read())?.recall).toContain(TIMER_LINE);

		await memory(u, false);
		expect((await read())?.recall).toBe("");
	});

	it("loses a kit's item when the kit goes, so nothing with its install id is left", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const talk = await liveTalk(u);
		await said(u, talk, "revision stops going in, I need ten minutes away");

		await u.t.mutation(api.kits.install.uninstall, { installId: copy._id });
		await settle(u);

		const held = await u.root.run((ctx) => ctx.db.get("sessions", talk));
		expect(held?.talkRecall).toEqual({ lines: [], surfaced: [], tools: [] });
	});
});

describe("a kit timer's end notice", () => {
	const timerItem = (name: string) => [
		{ ...EXAM_ITEMS[0], name } as (typeof EXAM_ITEMS)[number],
		...EXAM_ITEMS.slice(1),
	];

	async function sayable(name: string) {
		const u = await asNewUser();
		const copy = await install(
			u,
			await seedKit(u, "Exam night, sorted", timerItem(name))
		);
		return (
			await u.t.query(api.kits.itemUse.timer, {
				installId: copy._id,
				itemKey: copy.items[0]?.itemKey ?? "",
			})
		)?.sayable;
	}

	it("names the item unless it touches care or shares a word with the kit's name or needs", async () => {
		expect(await sayable("Ten minutes away")).toBe("Ten minutes away");
		expect(await sayable("Before your meds")).toBeUndefined();
		expect(await sayable("Ten minutes off revising for exams")).toBeUndefined();
		expect(await sayable("A sorted desk")).toBeUndefined();
	});
});
