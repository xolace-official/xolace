// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { itemKey } from "../memory/items";
import { KIT_TOOL_WEIGHT } from "../memory/toolOutcomes";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";

/** Remove, uninstall and erasure (#1236): the one kit purge, by install id. */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
const captured = vi.hoisted(
	() => [] as { event: string; properties?: Record<string, unknown> }[]
);
vi.mock("../posthog", () => ({
	posthog: {
		capture: (
			_ctx: unknown,
			args: { event: string; properties?: Record<string, unknown> }
		) => {
			captured.push(args);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));

const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2026, 11, 20, 12);

beforeEach(() => {
	captured.length = 0;
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const ITEMS = [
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
		whenToUse: "When it spikes",
	},
	{
		howToTell: "Your jaw unclenches",
		kind: "plain" as const,
		name: "Three slow breaths",
		steps: ["In for four, out for six"],
		whenToUse: "Before you walk in",
	},
];

async function seedKit(u: SeededUser, name = "Exam night, sorted") {
	return await u.root.mutation(internal.kits.seed.seedTeamKit, {
		coverKey: "dawn",
		forWhen: "The night before an exam",
		items: ITEMS,
		name,
		needs: [{ label: "Exams", slug: "exams" }],
		section: { line: "What helps", title: "Kits for exam season" },
	});
}

async function install(u: SeededUser, kitId: Id<"kits">) {
	const added = await u.t.mutation(api.kits.install.add, {
		kitId,
		source: "shelf",
	});
	if (!added.ok) {
		throw new Error("couldn't add the kit");
	}
	const row = await u.root.run((ctx) =>
		ctx.db.get("kit_installs", added.installId)
	);
	if (!row) {
		throw new Error("no install");
	}
	return row;
}

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

/**
 * Everything Xolace keeps about a kit tool, the way use and follow-ups leave
 * it: a later version, a lane entry for each, an outcome event, a planned
 * check-in, and a card that names it every way a card can.
 */
async function learnFrom(u: SeededUser, toolId: Id<"memory_items">) {
	return await u.root.run(async (ctx) => {
		const root = await ctx.db.get("memory_items", toolId);
		if (!root) {
			throw new Error("no tool");
		}
		await ctx.db.patch("memory_items", toolId, { latest: false });
		const { _id, _creationTime, ...fields } = root;
		const later = await ctx.db.insert("memory_items", {
			...fields,
			chainId: toolId,
			importance: 0.8,
			usedAt: Date.now(),
			version: 2,
		});
		const cardId = await ctx.db.insert("follow_up_cards", {
			anchorAnswer: "a_little",
			anchorItemId: later,
			anchorKind: "tool",
			anchorQuestion: "Did the walk help again?",
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: u.profileId,
			escalationDerived: false,
			fittingTools: [later],
			helpedPick: { at: Date.now(), itemId: later },
			nudgeAt: Date.now() + DAY,
			status: "resolved",
			tier: "standard",
			toolStarted: { at: Date.now(), itemId: later },
			userResponse: "lighter",
			workflowId: "wf1" as WorkflowId,
		});
		await ctx.db.insert("memory_outcome_events", {
			answer: "lighter",
			cardId,
			createdAt: Date.now(),
			emotionalProfileId: u.profileId,
			importance: 0.8,
			itemId: later,
		});
		await ctx.db.insert("event_check_ins", {
			date: "2026-12-24",
			dueAt: Date.now() + DAY,
			emotionalProfileId: u.profileId,
			itemId: later,
		});
		for (const id of [toolId, later]) {
			store.set(`${u.profileId}|${itemKey(id)}`, {
				filterValues: [{ name: "status", value: "item" }],
				key: itemKey(id),
				namespace: u.profileId,
				text: root.text,
			});
		}
		return { cardId, later };
	});
}

/** Purge steps ever scheduled, run or not: erasure must drive its own. */
const purgeStepsScheduled = (u: SeededUser) =>
	u.root.run(
		async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect()).filter(
				(j) => j.name.endsWith("kits/purge:step")
			).length
	);

const kitToolsLeft = (u: SeededUser) =>
	u.root.run(async (ctx) =>
		(await ctx.db.query("memory_items").collect()).filter(
			(i) => i.emotionalProfileId === u.profileId && i.fromKit === true
		)
	);

const rows = (u: SeededUser) =>
	u.root.run(async (ctx) => ({
		checkIns: (await ctx.db.query("event_check_ins").collect()).length,
		installs: (await ctx.db.query("kit_installs").collect()).length,
		outcomes: (await ctx.db.query("memory_outcome_events").collect()).length,
		purges: (await ctx.db.query("kit_purges").collect()).length,
	}));

describe("kits.install.uninstall", () => {
	it("takes the copy, every version of its tools and what Xolace learned from them, through scheduled batches", async () => {
		const u = await asNewUser();
		const kitId = await seedKit(u);
		const other = await seedKit(u, "Sunday scaries");
		const copy = await install(u, kitId);
		const kept = await install(u, other);
		const first = copy.items[0]?.toolId as Id<"memory_items">;
		const { cardId, later } = await learnFrom(u, first);

		const result = await u.t.mutation(api.kits.install.uninstall, {
			installId: copy._id,
		});

		expect(result).toEqual({ ok: true });
		// Gone from their kits at once; the purge runs scheduled.
		expect(
			await u.t.query(api.kits.page.get, { kitId, now: NOW })
		).not.toHaveProperty("installed");
		expect((await rows(u)).purges).toBe(1);
		await settle(u);

		expect(await rows(u)).toEqual({
			checkIns: 0,
			installs: 1,
			outcomes: 0,
			purges: 0,
		});
		const left = await kitToolsLeft(u);
		expect(left.map((t) => t._id).sort()).toEqual(
			kept.items.map((i) => i.toolId).sort()
		);
		for (const id of [first, later]) {
			expect(store.has(`${u.profileId}|${itemKey(id)}`)).toBe(false);
		}
		const card = await u.root.run((ctx) =>
			ctx.db.get("follow_up_cards", cardId)
		);
		expect(card).toMatchObject({ cardText: "How's it sitting now?" });
		expect(card).not.toHaveProperty("anchorItemId");
		expect(card).not.toHaveProperty("anchorQuestion");
		expect(card).not.toHaveProperty("anchorAnswer");
		expect(card).not.toHaveProperty("nudgeAt");
		expect(card).not.toHaveProperty("helpedPick");
		expect(card).not.toHaveProperty("toolStarted");
		expect(card?.fittingTools).toEqual([]);
	});

	it("keeps the first kit badge, sends kit_uninstalled with a banded time, and adding again starts fresh", async () => {
		const u = await asNewUser();
		const kitId = await seedKit(u);
		const copy = await install(u, kitId);
		vi.setSystemTime(NOW + 10 * DAY);

		await u.t.mutation(api.kits.install.uninstall, { installId: copy._id });
		await settle(u);

		const badges = await u.root.run((ctx) =>
			ctx.db
				.query("user_achievements")
				.withIndex("by_emotionalProfileId_and_achievementId", (q) =>
					q
						.eq("emotionalProfileId", u.profileId)
						.eq("achievementId", "first-kit")
				)
				.collect()
		);
		expect(badges).toHaveLength(1);
		expect(captured.filter((c) => c.event === "kit_uninstalled")).toEqual([
			expect.objectContaining({
				properties: {
					days_installed: "7_to_29",
					kit_source: "shelf",
					maker_type: "team",
				},
			}),
		]);
		const again = await install(u, kitId);
		expect(again._id).not.toBe(copy._id);
		const tools = await kitToolsLeft(u);
		expect(tools).toHaveLength(ITEMS.length);
		for (const tool of tools) {
			expect(tool).toMatchObject({ importance: KIT_TOOL_WEIGHT });
			expect(tool.usedAt).toBeUndefined();
		}
	});

	it("is refused as closed for someone else's copy, and still works with kits switched off", async () => {
		const u = await asNewUser();
		const stranger = await asNewUser(2, u.root);
		const copy = await install(u, await seedKit(u));

		expect(
			await stranger.t.mutation(api.kits.install.uninstall, {
				installId: copy._id,
			})
		).toEqual({ code: "closed", ok: false });
		expect((await rows(u)).installs).toBe(1);
		vi.stubEnv("KITS_ENABLED", "false");
		expect(
			await u.t.mutation(api.kits.install.uninstall, { installId: copy._id })
		).toEqual({ ok: true });
		await settle(u);
		expect((await rows(u)).installs).toBe(0);
		expect(await kitToolsLeft(u)).toEqual([]);
	});

	it("clears credit moved off a purged tool, even on a card that names none of them", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const kept = await install(u, await seedKit(u, "Sunday scaries"));
		const gone = copy.items[0]?.toolId as Id<"memory_items">;
		const picked = kept.items[0]?.toolId as Id<"memory_items">;
		// Credit guessed onto the kit tool, then moved by a "What helped?" pick.
		const eventId = await u.root.run(async (ctx) => {
			const cardId = await ctx.db.insert("follow_up_cards", {
				cardText: "How's it sitting now?",
				createdAt: Date.now(),
				emotionalProfileId: u.profileId,
				escalationDerived: false,
				helpedPick: { at: Date.now(), itemId: picked },
				status: "resolved",
				tier: "standard",
				userResponse: "lighter",
				workflowId: "wf1" as WorkflowId,
			});
			return await ctx.db.insert("memory_outcome_events", {
				answer: "lighter",
				cardId,
				createdAt: Date.now(),
				emotionalProfileId: u.profileId,
				importance: 0.8,
				itemId: picked,
				replaced: { itemId: gone },
			});
		});

		await u.t.mutation(api.kits.install.uninstall, { installId: copy._id });
		await settle(u);

		const event = await u.root.run((ctx) =>
			ctx.db.get("memory_outcome_events", eventId)
		);
		expect(event).toMatchObject({ itemId: picked });
		expect(event).not.toHaveProperty("replaced");
	});

	it("pages past more kit tools than one batch holds, theirs and another kit's alike", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const kept = await install(u, await seedKit(u, "Sunday scaries"));
		// Versions enough of both kits' tools that each takes several pages.
		await u.root.run(async (ctx) => {
			for (const entry of [...copy.items, ...kept.items]) {
				const tool = await ctx.db.get("memory_items", entry.toolId);
				if (!tool) {
					throw new Error("no tool");
				}
				const { _id, _creationTime, ...fields } = tool;
				for (let version = 2; version < 40; version++) {
					await ctx.db.insert("memory_items", {
						...fields,
						chainId: tool._id,
						latest: false,
						version,
					});
				}
			}
		});

		await u.t.mutation(api.kits.install.uninstall, { installId: copy._id });
		await settle(u);

		const left = await kitToolsLeft(u);
		expect(left).toHaveLength(kept.items.length * 39);
		expect(
			left.every(
				(t) => (t.source as { installId?: string }).installId === kept._id
			)
		).toBe(true);
		expect((await rows(u)).purges).toBe(0);
	});
});

describe("removing and restoring one item", () => {
	it("purges that item's tool and its learning, and leaves the rest of the copy", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const [timer, water] = copy.items as [
			Doc<"kit_installs">["items"][number],
			Doc<"kit_installs">["items"][number],
		];
		await u.t.mutation(api.kits.install.setTimer, {
			installId: copy._id,
			itemKey: timer.itemKey,
			minutes: 25,
		});
		const { later } = await learnFrom(u, timer.toolId);

		expect(
			await u.t.mutation(api.kits.install.removeItem, {
				installId: copy._id,
				itemKey: timer.itemKey,
			})
		).toEqual({ ok: true });
		await settle(u);

		const left = (await kitToolsLeft(u)).map((t) => t._id);
		expect(left).not.toContain(timer.toolId);
		expect(left).not.toContain(later);
		expect(left).toContain(water.toolId);
		expect(await rows(u)).toMatchObject({
			checkIns: 0,
			outcomes: 0,
			purges: 0,
		});
		const page = await u.t.query(api.kits.page.get, {
			kitId: copy.kitId,
			now: NOW,
		});
		const tools =
			page.kind === "shelf" ? (page.installed?.tools ?? []) : undefined;
		expect(tools?.map((t) => t.itemKey)).toEqual(
			copy.items.slice(1).map((i) => i.itemKey)
		);
		expect(page.kind === "shelf" && page.installed?.removed).toEqual([
			timer.itemKey,
		]);
		expect(
			await u.t.query(api.kits.itemUse.timer, {
				installId: copy._id,
				itemKey: timer.itemKey,
			})
		).toBeNull();
	});

	it("adds it back fresh from the kit's current version, sparing it from the purge still running", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const timer = copy.items[0] as Doc<"kit_installs">["items"][number];
		await u.t.mutation(api.kits.install.setTimer, {
			installId: copy._id,
			itemKey: timer.itemKey,
			minutes: 25,
		});
		const { later } = await learnFrom(u, timer.toolId);
		// The maker's newer version is live, with new words for the item.
		await u.root.run(async (ctx) => {
			const v1 = await ctx.db.get("kit_versions", copy.versionId);
			if (!v1) {
				throw new Error("no version");
			}
			const { _id, _creationTime, ...fields } = v1;
			const v2 = await ctx.db.insert("kit_versions", {
				...fields,
				items: v1.items.map((i) =>
					i.itemKey === timer.itemKey
						? { ...i, name: "Fifteen minutes away" }
						: i
				),
				number: 2,
			});
			await ctx.db.patch("kits", copy.kitId, { liveVersionId: v2 });
		});
		await u.t.mutation(api.kits.install.removeItem, {
			installId: copy._id,
			itemKey: timer.itemKey,
		});

		const restored = await u.t.mutation(api.kits.install.restoreItem, {
			installId: copy._id,
			itemKey: timer.itemKey,
		});
		await settle(u);

		expect(restored).toEqual({ ok: true });
		const after = await u.root.run((ctx) =>
			ctx.db.get("kit_installs", copy._id)
		);
		const entry = after?.items.find((i) => i.itemKey === timer.itemKey);
		expect(entry).toEqual({
			itemKey: timer.itemKey,
			toolId: expect.any(String),
			version: 2,
		});
		const tool = await u.root.run((ctx) =>
			ctx.db.get("memory_items", entry?.toolId as Id<"memory_items">)
		);
		expect(tool).toMatchObject({
			importance: KIT_TOOL_WEIGHT,
			latest: true,
			source: { installId: copy._id, itemKey: timer.itemKey, version: 2 },
			text: "Fifteen minutes away",
		});
		expect(tool?.usedAt).toBeUndefined();
		expect(await rows(u)).toMatchObject({ outcomes: 0, purges: 0 });
		expect(
			await u.t.query(api.kits.itemUse.timer, {
				installId: copy._id,
				itemKey: timer.itemKey,
			})
		).toEqual({
			minutes: 10,
			name: "Fifteen minutes away",
			sayable: "Fifteen minutes away",
		});
		const left = (await kitToolsLeft(u)).map((t) => t._id);
		expect(left).not.toContain(timer.toolId);
		expect(left).not.toContain(later);
		// Their copy stays on version 1; the item added back shows version 2's words.
		expect(after?.versionId).toBe(copy.versionId);
		const page = await u.t.query(api.kits.page.get, {
			kitId: copy.kitId,
			now: NOW,
		});
		const names =
			page.kind === "shelf" ? page.kit.items.map((i) => i.name) : [];
		expect(names).toEqual([
			"Fifteen minutes away",
			...ITEMS.slice(1).map((i) => i.name),
		]);
	});

	it("removes and adds back on a link-only copy, and removes with kits switched off", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const [timer, water] = copy.items as [
			Doc<"kit_installs">["items"][number],
			Doc<"kit_installs">["items"][number],
		];
		await u.root.run((ctx) =>
			ctx.db.patch("kits", copy.kitId, { shelf: "none" })
		);

		expect(
			await u.t.mutation(api.kits.install.removeItem, {
				installId: copy._id,
				itemKey: timer.itemKey,
			})
		).toEqual({ ok: true });
		expect(
			await u.t.mutation(api.kits.install.restoreItem, {
				acknowledgedUnreviewed: true,
				installId: copy._id,
				itemKey: timer.itemKey,
			})
		).toEqual({ ok: true });
		vi.stubEnv("KITS_ENABLED", "false");
		expect(
			await u.t.mutation(api.kits.install.removeItem, {
				installId: copy._id,
				itemKey: water.itemKey,
			})
		).toEqual({ ok: true });
		// Adding back is a way into kits, so it stays shut while they're off.
		expect(
			await u.t.mutation(api.kits.install.restoreItem, {
				acknowledgedUnreviewed: true,
				installId: copy._id,
				itemKey: water.itemKey,
			})
		).toEqual({ code: "closed", ok: false });
		await settle(u);

		const left = (await kitToolsLeft(u)).map((t) => t._id);
		expect(left).not.toContain(timer.toolId);
		expect(left).not.toContain(water.toolId);
		expect(left).toHaveLength(ITEMS.length - 1);
	});

	it("refuses a restore that has nothing to restore, and one the kit no longer has", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const timer = copy.items[0] as Doc<"kit_installs">["items"][number];

		expect(
			await u.t.mutation(api.kits.install.restoreItem, {
				installId: copy._id,
				itemKey: timer.itemKey,
			})
		).toEqual({ code: "closed", ok: false });
		await u.t.mutation(api.kits.install.removeItem, {
			installId: copy._id,
			itemKey: timer.itemKey,
		});
		expect(
			await u.t.mutation(api.kits.install.removeItem, {
				installId: copy._id,
				itemKey: timer.itemKey,
			})
		).toEqual({ code: "closed", ok: false });
		await u.root.run(async (ctx) => {
			const v1 = await ctx.db.get("kit_versions", copy.versionId);
			if (!v1) {
				throw new Error("no version");
			}
			const { _id, _creationTime, ...fields } = v1;
			const v2 = await ctx.db.insert("kit_versions", {
				...fields,
				items: v1.items.filter((i) => i.itemKey !== timer.itemKey),
				number: 2,
			});
			await ctx.db.patch("kits", copy.kitId, { liveVersionId: v2 });
		});

		expect(
			await u.t.mutation(api.kits.install.restoreItem, {
				installId: copy._id,
				itemKey: timer.itemKey,
			})
		).toEqual({ code: "unavailable", ok: false });
	});
});

describe("erasure runs the same purge for every install", () => {
	it("the data wipe takes every copy and what was learned from it", async () => {
		const u = await asNewUser();
		const a = await install(u, await seedKit(u));
		await install(u, await seedKit(u, "Sunday scaries"));
		const { later } = await learnFrom(
			u,
			a.items[0]?.toolId as Id<"memory_items">
		);

		await u.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: u.profileId,
		});
		await settle(u);

		// The wipe deletes every card, so clearing one is the uninstall tests'
		// job. Memory's drain skips kit tools: only the kit purge takes these.
		expect(await rows(u)).toEqual({
			checkIns: 0,
			installs: 0,
			outcomes: 0,
			purges: 0,
		});
		expect(await kitToolsLeft(u)).toEqual([]);
		expect(store.has(`${u.profileId}|${itemKey(later)}`)).toBe(false);
		expect(await purgeStepsScheduled(u)).toBe(0);
	});

	it("account deletion takes every copy, a purge left running, and a tool no copy points at", async () => {
		const u = await asNewUser();
		const a = await install(u, await seedKit(u));
		const b = await install(u, await seedKit(u, "Sunday scaries"));
		await learnFrom(u, a.items[0]?.toolId as Id<"memory_items">);
		// A purge left running whose own scheduled step never comes: only
		// erasure can finish it.
		await u.root.run(async (ctx) => {
			await ctx.db.delete("kit_installs", b._id);
			await ctx.db.insert("kit_purges", {
				createdAt: Date.now(),
				deleted: [],
				emotionalProfileId: u.profileId,
				installId: b._id,
				phase: "tools",
			});
		});
		// A kit tool whose copy is gone without a purge.
		await u.root.run(async (ctx) => {
			const tool = await ctx.db.get(
				"memory_items",
				a.items[1]?.toolId as Id<"memory_items">
			);
			if (!tool) {
				throw new Error("no tool");
			}
			const { _id, _creationTime, ...fields } = tool;
			await ctx.db.insert("memory_items", {
				...fields,
				source: { ...fields.source, installId: "gone-install" } as never,
			});
		});
		await u.root.run((ctx) =>
			ctx.db.patch("users", u.userId, { accountStatus: "purging" })
		);

		await u.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: u.userId,
		});
		await settle(u);

		expect(await kitToolsLeft(u)).toEqual([]);
		expect(await rows(u)).toMatchObject({ installs: 0, purges: 0 });
		expect(await purgeStepsScheduled(u)).toBe(0);
	});
});

describe("with personal memory off", () => {
	it("kits keep working while Xolace forgets what it learned from them, and learns again once it's back on", async () => {
		const u = await asNewUser();
		const copy = await install(u, await seedKit(u));
		const water = copy.items[1] as Doc<"kit_installs">["items"][number];
		await u.t.mutation(api.kits.itemUse.markUsed, {
			installId: copy._id,
			itemKey: water.itemKey,
			signal: "did_it",
		});
		await u.root.run(async (ctx) => {
			await ctx.db.patch("memory_items", water.toolId, { importance: 0.9 });
			const cardId = await ctx.db.insert("follow_up_cards", {
				cardText: "How's it sitting now?",
				createdAt: Date.now(),
				emotionalProfileId: u.profileId,
				escalationDerived: false,
				status: "resolved",
				tier: "standard",
				userResponse: "lighter",
				workflowId: "wf1" as WorkflowId,
			});
			await ctx.db.insert("memory_outcome_events", {
				answer: "lighter",
				cardId,
				createdAt: Date.now(),
				emotionalProfileId: u.profileId,
				importance: 0.9,
				itemId: water.toolId,
			});
		});

		await u.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await settle(u);

		expect((await rows(u)).outcomes).toBe(0);
		expect(await kitToolsLeft(u)).toHaveLength(ITEMS.length);
		expect(await u.t.query(api.kits.mine.holdsAny, {})).toBe(true);

		const tool = await u.root.run((ctx) =>
			ctx.db.get("memory_items", water.toolId)
		);
		expect(tool).toMatchObject({ importance: KIT_TOOL_WEIGHT });
		expect(tool?.usedAt).toBeUndefined();
		expect((await u.t.query(api.kits.mine.list, {}))?.installed).toHaveLength(
			1
		);
		const page = await u.t.query(api.kits.page.get, {
			kitId: copy.kitId,
			now: Date.now(),
		});
		expect(page.kind === "shelf" && page.installed?.tools).toHaveLength(
			ITEMS.length
		);
		expect(
			await u.t.mutation(api.kits.itemUse.markUsed, {
				installId: copy._id,
				itemKey: water.itemKey,
				signal: "did_it",
			})
		).toEqual({ ok: true });
		expect(
			(await u.root.run((ctx) => ctx.db.get("memory_items", water.toolId)))
				?.usedAt
		).toBeUndefined();

		vi.setSystemTime(Date.now() + 60_000);
		await u.t.mutation(api.preferences.update, { personalMemoryEnabled: true });
		await settle(u);
		await u.t.mutation(api.kits.itemUse.markUsed, {
			installId: copy._id,
			itemKey: water.itemKey,
			signal: "did_it",
		});

		expect(
			(await u.root.run((ctx) => ctx.db.get("memory_items", water.toolId)))
				?.usedAt
		).toBe(Date.now());
	});
});
