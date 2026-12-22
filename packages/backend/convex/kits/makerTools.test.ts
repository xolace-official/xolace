// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { itemKey, purgeSessionItems } from "../memory/items";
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

/** The forget workflow's wait can't run here: a test runs its purge itself. */
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = () => Promise.resolve("wf_forget" as never);
		cancel = () => Promise.resolve();
	}
	return { ...real, WorkflowManager };
});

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
	workpoolTest.register(u.root, "memoryWork");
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

/** Erases the session a tool's first version came from: the later one stays. */
const eraseFirstVersion = async (u: SeededUser, id: Id<"memory_items">) => {
	const sessionId = await seedSession(u.root, u.profileId, {});
	await u.root.run(async (ctx) => {
		const first = (await ctx.db.get("memory_items", id))?.chainId;
		if (!first) {
			throw new Error("no earlier version");
		}
		await ctx.db.patch("memory_items", first, { sessionId });
		await purgeSessionItems(ctx, u.profileId, [sessionId]);
		expect(await ctx.db.get("memory_items", first)).toBeNull();
		expect(await ctx.db.get("memory_items", id)).not.toBeNull();
	});
};

describe("adding their own kit back after removing it", () => {
	/** A kit that outlives its maker's copy, with that copy removed. */
	async function removedKit(u: SeededUser) {
		const kit = await madeKit(u);
		await u.root.run((ctx) =>
			ctx.db.patch("kits", kit.kitId, { linkedAt: NOW })
		);
		await u.t.mutation(api.kits.install.uninstall, {
			installId: kit.installId,
		});
		await settle(u);
		return kit;
	}
	const addBack = (u: SeededUser, kitId: Id<"kits">) =>
		u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });

	it("points at their own tools again, with no copy of them", async () => {
		const u = await asNewUser();
		const { kitId } = await removedKit(u);
		const before = await ownMemory(u);

		expect(await addBack(u, kitId)).toMatchObject({
			existing: false,
			ok: true,
		});
		await settle(u);
		expect((await kitTools(u)).map((t) => t.text)).toEqual(["Make tea"]);
		expect(await ownMemory(u)).toEqual(before);
	});

	it("points at a tool whose first version was erased in between", async () => {
		const u = await asNewUser();
		const { call, kitId } = await removedKit(u);
		await eraseFirstVersion(u, call);

		await addBack(u, kitId);
		expect((await kitTools(u)).map((t) => t.text)).toEqual(["Make tea"]);
	});

	it("makes a kit tool of one that's gone since", async () => {
		const u = await asNewUser();
		const { kitId, run } = await removedKit(u);
		await u.root.run((ctx) => ctx.db.delete("memory_items", run));

		await addBack(u, kitId);
		expect((await kitTools(u)).map((t) => t.text).sort()).toEqual([
			"A run round the park",
			"Make tea",
		]);
	});

	it("a data wipe in between leaves the kit no trace of their tools", async () => {
		const u = await asNewUser();
		const { kitId } = await removedKit(u);
		const kept = () => u.root.run((ctx) => ctx.db.get("kits", kitId));
		expect((await kept())?.makerTools).toHaveLength(2);

		await u.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: u.profileId,
		});
		await settle(u);
		const kit = await kept();
		expect(kit).not.toBeNull();
		expect(kit).not.toHaveProperty("makerTools");
	});
});

describe("adding back an item whose own tool is gone", () => {
	it("points at it still when only its first version was erased", async () => {
		const u = await asNewUser();
		const { call, installId, kitId } = await madeKit(u);
		const change = { installId, itemKey: await keyOf(u, kitId, 1) };
		await u.t.mutation(api.kits.install.removeItem, change);
		await eraseFirstVersion(u, call);

		await u.t.mutation(api.kits.install.restoreItem, change);
		expect((await kitTools(u)).map((t) => t.text)).toEqual(["Make tea"]);
	});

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

/** What helped? on a check-in, as they see it. */
const helpedNames = async (u: SeededUser) => {
	const helped = await u.t.query(api.followUps.whatHelped.get, {
		answer: "lighter",
		cardId: await openCard(u),
	});
	return helped?.tools.map((t) => t.name).sort();
};

/** Each item's tool on the kit page: whether it's there, and a kit tool. */
const pageTools = async (u: SeededUser, kitId: Id<"kits">) => {
	const { installed } = await page(u, kitId);
	return await u.root.run((ctx) =>
		Promise.all(
			installed.tools.map(async ({ toolId }) => {
				const tool = await ctx.db.get("memory_items", toolId);
				return tool && (tool.fromKit ? `kit: ${tool.text}` : tool.text);
			})
		)
	);
};

const memory = async (u: SeededUser, on: boolean) => {
	await u.t.mutation(api.preferences.update, { personalMemoryEnabled: on });
	await settle(u);
};

describe("an own tool that goes while the kit is installed", () => {
	const KEPT = ["A run round the park", "Call someone who makes you laugh"];
	const ownIds = (u: SeededUser) =>
		u.root.run(async (ctx) =>
			(await ctx.db.query("memory_items").collect()).filter((i) => !i.fromKit)
		);

	it("forgotten: its item becomes a kit tool with no history, shown once and usable", async () => {
		const u = await asNewUser();
		const { installId, kitId, run } = await madeKit(u);

		const { forgetId } = await u.t.mutation(api.memory.remember.forget, {
			itemId: run,
		});

		expect(await pageTools(u, kitId)).toEqual([
			`kit: ${KEPT[0]}`,
			"Call Kofi",
			"kit: Make tea",
		]);
		const [made] = (await kitTools(u)).filter((t) => t.text === KEPT[0]);
		expect(made).toMatchObject({ importance: 0.6, version: 1 });
		expect(made?.usedAt).toBeUndefined();
		expect(await helpedNames(u)).toEqual([KEPT[0], "Call Kofi", "Make tea"]);

		await u.t.mutation(api.kits.itemUse.markUsed, {
			installId,
			itemKey: await keyOf(u, kitId, 0),
			signal: "did_it",
		});
		const used = (await kitTools(u)).filter((t) => t.usedAt !== undefined);
		expect(used.map((t) => t.text)).toEqual([KEPT[0]]);

		// Past the undo window the words go, and the item stays.
		await u.root.mutation(internal.memory.forget.purgeForgotten, { forgetId });
		await settle(u);
		expect((await ownIds(u)).map((i) => i.text)).toEqual([
			"Call Kofi",
			"Call Kofi",
		]);
		expect(await pageTools(u, kitId)).toEqual([
			`kit: ${KEPT[0]}`,
			"Call Kofi",
			"kit: Make tea",
		]);
	});

	it("forgotten, then undone: the item stands for their tool again, shown once", async () => {
		const u = await asNewUser();
		const { kitId, run } = await madeKit(u);
		const { forgetId } = await u.t.mutation(api.memory.remember.forget, {
			itemId: run,
		});

		await u.t.mutation(api.memory.remember.undoForget, { forgetId });

		expect(await pageTools(u, kitId)).toEqual([
			KEPT[0],
			"Call Kofi",
			"kit: Make tea",
		]);
		expect(await helpedNames(u)).toEqual([KEPT[0], "Call Kofi", "Make tea"]);
		await settle(u);
		expect((await kitTools(u)).map((t) => t.text)).toEqual(["Make tea"]);
	});

	it("forgotten, its first version erased, then undone: still one tool", async () => {
		const u = await asNewUser();
		const { call, kitId } = await madeKit(u);
		const { forgetId } = await u.t.mutation(api.memory.remember.forget, {
			itemId: call,
		});
		await eraseFirstVersion(u, call);

		await u.t.mutation(api.memory.remember.undoForget, { forgetId });
		await settle(u);
		expect((await pageTools(u, kitId))[1]).toBe("Call Kofi");
		expect((await kitTools(u)).map((t) => t.text)).toEqual(["Make tea"]);
	});

	it("added back while forgotten, then undone: still one tool", async () => {
		const u = await asNewUser();
		const { installId, kitId, run } = await madeKit(u);
		const change = { installId, itemKey: await keyOf(u, kitId, 0) };
		await u.t.mutation(api.kits.install.removeItem, change);
		const { forgetId } = await u.t.mutation(api.memory.remember.forget, {
			itemId: run,
		});
		expect((await kitTools(u)).map((t) => t.text)).toEqual(["Make tea"]);
		await u.t.mutation(api.kits.install.restoreItem, change);
		expect((await pageTools(u, kitId))[0]).toBe(`kit: ${KEPT[0]}`);

		await u.t.mutation(api.memory.remember.undoForget, { forgetId });

		expect((await pageTools(u, kitId))[0]).toBe(KEPT[0]);
		expect(await helpedNames(u)).toEqual([KEPT[0], "Call Kofi", "Make tea"]);
	});

	it("memory off: every item stays as a kit tool, each shown once when memory is back", async () => {
		const u = await asNewUser();
		const { kitId } = await madeKit(u);
		const all = [...KEPT, "Make tea"];

		await memory(u, false);
		expect(await ownIds(u)).toEqual([]);
		expect(await pageTools(u, kitId)).toEqual(all.map((t) => `kit: ${t}`));

		await memory(u, true);
		expect(await helpedNames(u)).toEqual(all);
		expect(await kitTools(u)).toHaveLength(all.length);
	});

	it("its session erased: the item follows the version that's left, else becomes a kit tool", async () => {
		const u = await asNewUser();
		const { call, kitId, run } = await madeKit(u);
		const [whole, first] = await Promise.all([
			seedSession(u.root, u.profileId, {}),
			seedSession(u.root, u.profileId, {}),
		]);
		await u.root.run(async (ctx) => {
			const root = async (id: Id<"memory_items">) =>
				(await ctx.db.get("memory_items", id))?.chainId ?? id;
			for (const id of [run, await root(run)]) {
				await ctx.db.patch("memory_items", id, { sessionId: whole });
			}
			await ctx.db.patch("memory_items", await root(call), {
				sessionId: first,
			});
			await purgeSessionItems(ctx, u.profileId, [whole, first]);
		});

		expect(await pageTools(u, kitId)).toEqual([
			`kit: ${KEPT[0]}`,
			"Call Kofi",
			"kit: Make tea",
		]);
		expect(await helpedNames(u)).toEqual([KEPT[0], "Call Kofi", "Make tea"]);
	});

	it("a data wipe makes no kit tools, and takes the kit", async () => {
		const u = await asNewUser();
		await madeKit(u);
		await u.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", u.profileId, {
				dataWipeInProgress: true,
			})
		);

		await u.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: u.profileId,
		});
		expect((await kitTools(u)).length).toBeLessThanOrEqual(1);
		await settle(u);

		const left = await u.root.run(async (ctx) => ({
			installs: await ctx.db.query("kit_installs").collect(),
			items: await ctx.db.query("memory_items").collect(),
		}));
		expect(left).toEqual({ installs: [], items: [] });
	});
});

describe("each tool shows once", () => {
	const names = ["A run round the park", "Call Kofi", "Make tea"];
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
