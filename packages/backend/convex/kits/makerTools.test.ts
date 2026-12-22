// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { itemKey } from "../memory/items";
import { seedKitTools, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import type { MadeItem } from "./validators";

/**
 * A maker keeps their own tools (#1238): a kit item drafted from one stands for
 * it, with no copy, and nothing done to the kit touches it. Only what they
 * wrote fresh becomes a kit tool.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...(await mocks()).rateLimiterMock(),
}));

const NOW = Date.UTC(2026, 11, 20, 12);
const LOUD = "When revision stops going in";
const TALK_KEY = "talk-key";

beforeEach(() => {
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

/** A tool of their own on its second version, credited by an answered check-in. */
async function ownTool(u: SeededUser, name: string) {
	const latest = await u.root.run(async (ctx) => {
		const words = {
			createdAt: NOW,
			emotionalProfileId: u.profileId,
			importance: 0.7,
			lastSeenAt: NOW,
			origin: "stated" as const,
			sightings: 1,
			source: { kind: "user" as const },
			status: "confirmed" as const,
			text: name,
			tool: { name, steps: ["Go"], whenToUse: LOUD },
			type: "tool" as const,
		};
		const root = await ctx.db.insert("memory_items", {
			...words,
			latest: false,
			version: 1,
		});
		const second = await ctx.db.insert("memory_items", {
			...words,
			chainId: root,
			latest: true,
			version: 2,
		});
		const cardId = await ctx.db.insert("follow_up_cards", {
			anchorItemId: second,
			anchorKind: "tool",
			cardText: "How's it sitting now?",
			createdAt: NOW - 1,
			emotionalProfileId: u.profileId,
			escalationDerived: false,
			fittingTools: [second],
			helpedPick: { at: NOW, itemId: second },
			status: "resolved",
			tier: "standard",
			userResponse: "lighter",
			workflowId: "wf1" as WorkflowId,
		});
		await ctx.db.insert("memory_outcome_events", {
			answer: "lighter",
			cardId,
			createdAt: NOW,
			emotionalProfileId: u.profileId,
			importance: 0.7,
			itemId: second,
		});
		return second;
	});
	store.set(`${u.profileId}|${itemKey(latest)}`, {
		filterValues: [
			{ name: "granularLabel", value: "tool" },
			{ name: "status", value: "item" },
		],
		key: itemKey(latest),
		namespace: u.profileId,
		text: `${name} ${LOUD}`,
	});
	return latest;
}

const item = (name: string, toolId?: Id<"memory_items">): MadeItem => ({
	draftedBy: "maker",
	howToTell: "",
	kind: "plain",
	name,
	steps: [],
	...(toolId ? { toolId } : {}),
	whenToUse: LOUD,
});

async function save(u: SeededUser, items: MadeItem[]) {
	await u.root.run(async (ctx) => {
		await ctx.db.insert("kit_needs", {
			active: true,
			label: "Exams",
			order: 0,
			slug: "exams",
			updatedAt: NOW,
			updatedBy: "test",
		});
	});
	const result = await u.t.mutation(api.kits.make.save, {
		coverKey: "ember",
		forWhen: "The night before an exam",
		from: "tools",
		items,
		name: "Exam night",
		needs: ["exams"],
		prompted: true,
		todayStartsAt: NOW,
	});
	if (!result.ok) {
		throw new Error(`not saved: ${result.code}`);
	}
	await settle(u);
	return result;
}

/** A kit from two tools of their own, the second reworded, and one new item. */
async function madeKit(u: SeededUser) {
	const run = await ownTool(u, "A run round the park");
	const call = await ownTool(u, "Call Kofi");
	const saved = await save(u, [
		item("A run round the park", run),
		item("Call someone who makes you laugh", call),
		item("Make tea"),
	]);
	return { ...saved, call, run };
}

const kitTools = (u: SeededUser) =>
	u.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect()).filter((i) => i.fromKit)
	);

/** Everything Xolace holds of their own tools, to compare before and after. */
const ownMemory = (u: SeededUser) =>
	u.root.run(async (ctx) => ({
		cards: await ctx.db.query("follow_up_cards").collect(),
		credits: await ctx.db.query("memory_outcome_events").collect(),
		items: (await ctx.db.query("memory_items").collect()).filter(
			(i) => !i.fromKit
		),
	}));
const ownLane = (u: SeededUser, ...ids: Id<"memory_items">[]) =>
	ids.map((id) => store.has(`${u.profileId}|${itemKey(id)}`));

const page = async (u: SeededUser, kitId: Id<"kits">) => {
	const read = await u.t.query(api.kits.page.get, { kitId, now: NOW });
	if (read.kind !== "shelf" || !read.installed) {
		throw new Error("no page of their copy");
	}
	return { ...read, installed: read.installed };
};
const keyOf = async (u: SeededUser, kitId: Id<"kits">, at: number) =>
	(await page(u, kitId)).kit.items[at]?.itemKey ?? "";

describe("saving a kit from their own tools", () => {
	it("copies none of them: only the new item becomes a kit tool, and the page shows every item", async () => {
		const u = await asNewUser();
		const before = await madeKit(u);

		expect((await kitTools(u)).map((t) => t.text)).toEqual(["Make tea"]);
		const { installed, isMaker, kit } = await page(u, before.kitId);
		expect(isMaker).toBe(true);
		expect(kit.items.map((i) => i.name)).toEqual([
			"A run round the park",
			"Call someone who makes you laugh",
			"Make tea",
		]);
		expect(installed.tools.map((t) => t.itemKey)).toEqual(
			kit.items.map((i) => i.itemKey)
		);
		// The words they changed for the kit aren't written over their tool.
		const { items } = await ownMemory(u);
		expect(items.map((i) => i.text)).toEqual([
			"A run round the park",
			"A run round the park",
			"Call Kofi",
			"Call Kofi",
		]);
	});

	it("marks their own tool used from the kit's page", async () => {
		const u = await asNewUser();
		const { installId, kitId, run } = await madeKit(u);
		vi.setSystemTime(NOW + 1000);

		await u.t.mutation(api.kits.itemUse.markUsed, {
			installId,
			itemKey: await keyOf(u, kitId, 0),
			signal: "did_it",
		});

		const tool = await u.root.run((ctx) => ctx.db.get("memory_items", run));
		expect(tool?.usedAt).toBe(NOW + 1000);
	});

	it("points at nothing that isn't a tool of theirs, and at each tool once", async () => {
		const u = await asNewUser();
		const { t: _, ...other } = await asNewUser(2, u.root);
		const theirs = await ownTool({ ...other, t: u.t }, "Someone else's walk");
		const run = await ownTool(u, "A run round the park");
		const [kitTool] = await seedKitTools(u.root, u.profileId, 1);

		await save(u, [
			item("Not mine", theirs),
			item("From another kit", kitTool),
			item("A run", run),
			item("The same run", run),
		]);

		expect((await kitTools(u)).map((t) => t.text).sort()).toEqual([
			"A kit's tool",
			"From another kit",
			"Not mine",
			"The same run",
		]);
	});
});

describe("their own tools outlive the kit", () => {
	it("removing the kit deletes it and its new item, and leaves theirs as they were", async () => {
		const u = await asNewUser();
		const { call, installId, run } = await madeKit(u);
		const before = await ownMemory(u);

		await u.t.mutation(api.kits.install.uninstall, { installId });
		await settle(u);

		expect(await kitTools(u)).toEqual([]);
		expect(await ownMemory(u)).toEqual(before);
		expect(ownLane(u, run, call)).toEqual([true, true]);
		const kits = await u.root.run((ctx) => ctx.db.query("kits").collect());
		expect(kits).toEqual([]);
	});

	it("removing an item leaves its tool, and adding it back points at that tool again", async () => {
		const u = await asNewUser();
		const { call, installId, kitId, run } = await madeKit(u);
		const before = await ownMemory(u);
		const key = await keyOf(u, kitId, 0);

		await u.t.mutation(api.kits.install.removeItem, {
			installId,
			itemKey: key,
		});
		await settle(u);
		expect((await page(u, kitId)).installed.removed).toEqual([key]);
		expect(await ownMemory(u)).toEqual(before);
		expect(ownLane(u, run, call)).toEqual([true, true]);

		await u.t.mutation(api.kits.install.restoreItem, {
			installId,
			itemKey: key,
		});
		await settle(u);
		expect((await page(u, kitId)).installed.removed).toEqual([]);
		expect((await kitTools(u)).map((t) => t.text)).toEqual(["Make tea"]);

		await u.t.mutation(api.kits.install.uninstall, { installId });
		await settle(u);
		expect(await ownMemory(u)).toEqual(before);
	});
});

describe("adding back an item whose own tool is gone", () => {
	it("makes it a kit tool, which goes with the kit", async () => {
		const u = await asNewUser();
		const { installId, kitId, run } = await madeKit(u);
		const change = { installId, itemKey: await keyOf(u, kitId, 0) };
		await u.t.mutation(api.kits.install.removeItem, change);
		await u.root.run((ctx) => ctx.db.delete("memory_items", run));

		expect(await u.t.mutation(api.kits.install.restoreItem, change)).toEqual({
			ok: true,
		});
		expect((await kitTools(u)).map((t) => t.text).sort()).toEqual([
			"A run round the park",
			"Make tea",
		]);

		await u.t.mutation(api.kits.install.uninstall, { installId });
		await settle(u);
		expect(await kitTools(u)).toEqual([]);
	});
});

describe("each tool shows once", () => {
	const names = ["A run round the park", "Call Kofi", "Make tea"];
	const openCard = async (u: SeededUser) => {
		const cardId = await u.root.run((ctx) =>
			ctx.db.insert("follow_up_cards", {
				cardText: "Revision stops going in.",
				createdAt: NOW,
				emotionalProfileId: u.profileId,
				escalationDerived: false,
				origin: "event_check_in",
				status: "shown",
				tier: "standard",
				workflowId: "wf2" as WorkflowId,
			})
		);
		await u.root.action(internal.followUps.nextStep.fit, { cardId });
		return cardId;
	};

	it("in What helped? and on a check-in's tool sheet", async () => {
		const u = await asNewUser();
		const { run, call } = await madeKit(u);
		const cardId = await openCard(u);

		const fitting = await u.root.run((ctx) =>
			ctx.db.get("follow_up_cards", cardId)
		);
		expect(fitting?.fittingTools).toHaveLength(names.length);
		const helped = await u.t.query(api.followUps.whatHelped.get, {
			answer: "lighter",
			cardId,
		});
		expect(helped?.tools.map((t) => t.name).sort()).toEqual(names);
		const next = await u.t.query(api.followUps.nextStep.get, {
			answer: "still_here",
			cardId,
		});
		expect([run, call]).toContain(next?.tool?.id);
	});

	it("in Talk, theirs as their own", async () => {
		const u = await asNewUser();
		await madeKit(u);
		const sessionId = await seedSession(u.root, u.profileId, {
			state: "initiated",
			talkKey: TALK_KEY,
			talkMemoryGeneration: 0,
			talkRecall: { lines: [], surfaced: [] },
		});

		await u.root.action(internal.talk.remember.recall, {
			query: "revision stops going in, maybe a run round the park",
			sessionId,
		});

		const turn = await u.root.query(internal.talk.remember.forTurn, {
			now: NOW,
			sessionId,
			talkKey: TALK_KEY,
		});
		expect(turn?.tools?.split("A run round the park")).toHaveLength(2);
		expect(turn?.tools).toContain(
			`A run round the park: ${LOUD} (their own, not from a kit)`
		);
	});
});
