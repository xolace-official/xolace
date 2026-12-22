// @vitest-environment edge-runtime
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { ERROR_CODES } from "../lib/shared";
import { seedKitTools } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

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
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

const NOW = Date.UTC(2026, 11, 20, 12);
const SECTION = {
	line: "What helps, from people who've been there",
	title: "Kits for exam season",
};

beforeEach(() => {
	captured.length = 0;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

async function withResetExercise(u: SeededUser) {
	await u.root.run((ctx) =>
		ctx.db.insert("exercises", {
			active: true,
			createdAt: NOW,
			estimatedMinutes: 2,
			intensityRange: { max: 10, min: 0 },
			steps: [{ content: "Breathe in.", order: 1, type: "breath" }],
			targetEmotions: [],
			title: "reset",
			type: "breathing",
			updatedAt: NOW,
		})
	);
}

const ITEMS = [
	{
		contentKey: "reset",
		howToTell: "Your shoulders drop",
		kind: "exercise" as const,
		name: "Reset",
		note: "It got me through finals",
		steps: [],
		whenToUse: "The night before, when your head won't stop",
	},
	{
		action: { kind: "timer" as const, minutes: 10 },
		howToTell: "You can start the next page",
		kind: "plain" as const,
		name: "Ten minutes away",
		steps: ["Phone in another room", "Walk round the block"],
		whenToUse: "When revision stops going in",
	},
	{
		contentKey: "anxiety",
		howToTell: "You feel less alone with it",
		kind: "xolacer" as const,
		name: "Talk it through",
		steps: [],
		whenToUse: "When the worry won't shrink",
	},
];

async function seedExamKit(u: SeededUser): Promise<Id<"kits">> {
	await withResetExercise(u);
	return await u.root.mutation(internal.kits.seed.seedTeamKit, {
		coverKey: "dawn",
		forWhen: "The night before an exam, when your head won't stop",
		items: ITEMS,
		name: "Exam night, sorted",
		needs: [{ label: "Exams", slug: "exams" }],
		section: SECTION,
	});
}

describe("kits.shelf.section", () => {
	it("shows the team's section with its kit cards", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);

		const section = await u.t.query(api.kits.shelf.section, { now: NOW });

		expect(section).toEqual({
			...SECTION,
			kits: [
				{
					coverKey: "dawn",
					id: kitId,
					itemKinds: ["exercise", "plain", "xolacer"],
					maker: { credit: { kind: "team" }, type: "team" },
					name: "Exam night, sorted",
					needs: [{ label: "Exams", slug: "exams" }],
				},
			],
		});
	});

	it("leaves out a kit that is no longer on the shelf", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "delisted" })
		);

		expect(await u.t.query(api.kits.shelf.section, { now: NOW })).toBeNull();
	});

	it("reads as nothing when kits are switched off", async () => {
		const u = await asNewUser();
		await seedExamKit(u);
		vi.stubEnv("KITS_ENABLED", "false");

		expect(await u.t.query(api.kits.shelf.section, { now: NOW })).toBeNull();
	});

	it("with no season pick, shows ranked kits first and unranked ones after", async () => {
		const u = await asNewUser();
		const unranked = await seedExamKit(u);
		const ranked = await u.root.mutation(internal.kits.seed.seedTeamKit, {
			coverKey: "fern",
			forWhen: "Your first week",
			items: ITEMS,
			name: "First week",
			needs: [{ label: "New place", slug: "new_place" }],
			shelfRank: 1,
		});
		await u.root.run(async (ctx) => {
			const config = await ctx.db.query("kit_shelf_config").first();
			if (config) {
				await ctx.db.patch("kit_shelf_config", config._id, { seasonPick: [] });
			}
		});

		const section = await u.t.query(api.kits.shelf.section, { now: NOW });

		expect(section?.kits.map((k) => k.id)).toEqual([ranked, unranked]);
	});

	it("treats a missing switch as on", async () => {
		const u = await asNewUser();
		await seedExamKit(u);
		vi.stubEnv("KITS_ENABLED", undefined);

		expect(
			await u.t.query(api.kits.shelf.section, { now: NOW })
		).not.toBeNull();
	});
});

describe("kits.page.get", () => {
	it("shows a shelf kit's page with every item", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);

		const page = await u.t.query(api.kits.page.get, { kitId });

		expect(page.kind).toBe("shelf");
		if (page.kind !== "shelf") {
			return;
		}
		expect(page.isMaker).toBe(false);
		expect(page.kit.forWhen).toBe(
			"The night before an exam, when your head won't stop"
		);
		expect(page.kit.items.map((i) => [i.kind, i.name])).toEqual([
			["exercise", "Reset"],
			["plain", "Ten minutes away"],
			["xolacer", "Talk it through"],
		]);
		expect(page.kit.items[0]).toMatchObject({
			contentKey: "reset",
			note: "It got me through finals",
		});
		expect(page.kit.items[1]?.action).toEqual({ kind: "timer", minutes: 10 });
	});

	it("reads as closed when switched off, delisted, taken down, unknown or malformed", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		const delisted = await seedExamKit(u);
		const takenDown = await seedExamKit(u);
		const gone = await seedExamKit(u);
		await u.root.run(async (ctx) => {
			await ctx.db.patch("kits", delisted, { shelf: "delisted" });
			await ctx.db.patch("kits", takenDown, { shelf: "taken_down" });
			await ctx.db.delete("kits", gone);
		});
		const closed = { kind: "closed" };

		for (const id of [delisted, takenDown, gone, "nope"]) {
			expect(await u.t.query(api.kits.page.get, { kitId: id })).toEqual(closed);
		}
		expect(await u.t.query(api.kits.page.get, { kitId })).toMatchObject({
			kind: "shelf",
		});
		vi.stubEnv("KITS_ENABLED", "off");
		expect(await u.t.query(api.kits.page.get, { kitId })).toEqual(closed);
	});

	it("shows the kit's needs, re-tagged without a new version", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.root.run(async (ctx) => {
			await ctx.db.insert("kit_needs", {
				active: true,
				label: "Sleep",
				order: 1,
				slug: "sleep",
				updatedAt: NOW,
				updatedBy: "test",
			});
			await ctx.db.patch("kits", kitId, { needs: ["sleep"] });
		});
		const sleep = [{ label: "Sleep", slug: "sleep" }];

		const page = await u.t.query(api.kits.page.get, { kitId });
		const section = await u.t.query(api.kits.shelf.section, { now: NOW });

		expect(page).toMatchObject({ kit: { needs: sleep } });
		expect(section?.kits[0]?.needs).toEqual(sleep);
	});
});

describe("a maker's id", () => {
	it("never reaches a client, from the section or a kit's page", async () => {
		const maker = await asNewUser(1);
		const reader = await asNewUser(2, maker.root);
		const teamKit = await seedExamKit(maker);
		const kitId = await maker.root.run(async (ctx) => {
			const team = await ctx.db.get("kits", teamKit);
			const version = team?.liveVersionId
				? await ctx.db.get("kit_versions", team.liveVersionId)
				: null;
			if (!version) {
				throw new Error("seeded kit has no live version");
			}
			const id = await ctx.db.insert("kits", {
				coverKey: version.coverKey,
				createdAt: NOW,
				credit: { campus: "KNUST", firstName: "Efua", kind: "person" },
				makerType: "user",
				makerUserId: maker.profileId,
				needs: version.needs,
				shelf: "listed",
			});
			const { _id, _creationTime, ...copy } = version;
			const liveVersionId = await ctx.db.insert("kit_versions", {
				...copy,
				kitId: id,
			});
			await ctx.db.patch("kits", id, { liveVersionId });
			const config = await ctx.db.query("kit_shelf_config").first();
			if (config) {
				await ctx.db.patch("kit_shelf_config", config._id, {
					seasonPick: [...config.seasonPick, id],
				});
			}
			return id;
		});

		const section = await reader.t.query(api.kits.shelf.section, { now: NOW });
		const reads = [
			section,
			await reader.t.query(api.kits.page.get, { kitId }),
			await maker.t.query(api.kits.page.get, { kitId }),
		];

		expect(section?.kits.map((k) => k.id)).toContain(kitId);
		for (const read of reads) {
			const json = JSON.stringify(read);
			expect(json).not.toContain(maker.profileId);
			expect(json).not.toContain(maker.userId);
			expect(json).not.toContain("makerUserId");
		}
		expect(reads[2]).toMatchObject({ isMaker: true });
		expect(reads[1]).toMatchObject({
			isMaker: false,
			kit: { maker: { credit: { firstName: "Efua" }, type: "user" } },
		});
	});
});

describe("kits.seed.seedTeamKit", () => {
	it("keys items by their content key, never a database id", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);

		const items = await u.root.run(async (ctx) => {
			const kit = await ctx.db.get("kits", kitId);
			const version = kit?.liveVersionId
				? await ctx.db.get("kit_versions", kit.liveVersionId)
				: null;
			return version?.items ?? [];
		});

		expect(items.map((i) => ("contentKey" in i ? i.contentKey : null))).toEqual(
			["reset", null, "anxiety"]
		);
		expect(new Set(items.map((i) => i.itemKey)).size).toBe(3);
	});

	it("puts a new need after the ones the shelf already has", async () => {
		const u = await asNewUser();
		await seedExamKit(u);
		await u.root.mutation(internal.kits.seed.seedTeamKit, {
			coverKey: "fern",
			forWhen: "Your first week",
			items: ITEMS,
			name: "First week",
			needs: [{ label: "New place", slug: "new_place" }],
		});

		const needs = await u.root.run((ctx) =>
			ctx.db.query("kit_needs").collect()
		);

		expect(needs.map((n) => [n.slug, n.order])).toEqual([
			["exams", 0],
			["new_place", 1],
		]);
	});

	it("refuses a content key this deployment doesn't have", async () => {
		const u = await asNewUser();

		await expect(
			u.root.mutation(internal.kits.seed.seedTeamKit, {
				coverKey: "dawn",
				forWhen: "Before an exam",
				items: ITEMS,
				name: "Exam night",
				needs: [{ label: "Exams", slug: "exams" }],
			})
		).rejects.toThrow("invalid_seed");
	});
});

async function kitTools(u: SeededUser) {
	return await u.root.run(async (ctx) =>
		(
			await ctx.db
				.query("memory_items")
				.withIndex("by_emotionalProfileId_and_type_and_latest", (q) =>
					q
						.eq("emotionalProfileId", u.profileId)
						.eq("type", "tool")
						.eq("latest", true)
				)
				.collect()
		).filter((i) => i.source.kind === "kit")
	);
}

describe("kits.install.add", () => {
	it("makes every item a confirmed kit tool, once; adding again opens the same copy", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);

		const added = await u.t.mutation(api.kits.install.add, {
			kitId,
			source: "shelf",
		});
		const again = await u.t.mutation(api.kits.install.add, {
			kitId,
			source: "shelf",
		});

		expect(added).toMatchObject({ existing: false, ok: true });
		expect(again).toEqual({
			existing: true,
			installId: added.ok ? added.installId : null,
			ok: true,
		});
		const tools = await kitTools(u);
		expect(tools.map((t) => [t.status, t.tool?.name, t.tool?.opens])).toEqual([
			["confirmed", "Reset", { key: "reset", kind: "exercise" }],
			["confirmed", "Ten minutes away", undefined],
			["confirmed", "Talk it through", { key: "anxiety", kind: "xolacer" }],
		]);
		expect(captured.filter((c) => c.event === "kit_installed")).toEqual([
			expect.objectContaining({
				properties: {
					install_source: "shelf",
					item_count: 3,
					kit_source: "shelf",
					maker_type: "team",
				},
			}),
		]);
	});

	it("adds a kit afresh after a data wipe, which takes their copy with its tools", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });

		await u.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: u.profileId,
		});

		const copies = await u.root.run((ctx) =>
			ctx.db
				.query("kit_installs")
				.withIndex("by_emotionalProfileId_and_kitId", (q) =>
					q.eq("emotionalProfileId", u.profileId)
				)
				.collect()
		);
		expect(copies).toEqual([]);
		expect(await kitTools(u)).toEqual([]);
		const added = await u.t.mutation(api.kits.install.add, {
			kitId,
			source: "shelf",
		});
		expect(added).toMatchObject({ existing: false, ok: true });
		expect((await kitTools(u)).map((t) => t.tool?.name)).toEqual([
			"Reset",
			"Ten minutes away",
			"Talk it through",
		]);
	});

	it("keeps kit tools apart from a matching own tool and from another kit's", async () => {
		const u = await asNewUser();
		const exams = await seedExamKit(u);
		const firstWeek = await u.root.mutation(internal.kits.seed.seedTeamKit, {
			coverKey: "fern",
			forWhen: "Your first week",
			items: ITEMS,
			name: "First week",
			needs: [{ label: "New place", slug: "new_place" }],
		});
		const own = await u.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: NOW,
				emotionalProfileId: u.profileId,
				importance: 0.6,
				lastSeenAt: NOW,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Reset",
				tool: { name: "Reset", steps: [], whenToUse: "Before bed" },
				type: "tool",
				version: 1,
			})
		);
		const ownBefore = await u.root.run((ctx) =>
			ctx.db.get("memory_items", own)
		);

		await u.t.mutation(api.kits.install.add, { kitId: exams, source: "shelf" });
		await u.t.mutation(api.kits.install.add, {
			kitId: firstWeek,
			source: "shelf",
		});

		expect(await u.root.run((ctx) => ctx.db.get("memory_items", own))).toEqual(
			ownBefore
		);
		const resets = (await kitTools(u)).filter((t) => t.text === "Reset");
		expect(
			resets.map((t) => ({
				chainId: t.chainId,
				kitId: t.source.kind === "kit" ? t.source.kitId : null,
				version: t.version,
			}))
		).toEqual([
			{ chainId: undefined, kitId: exams, version: 1 },
			{ chainId: undefined, kitId: firstWeek, version: 1 },
		]);
	});

	it("is refused as closed when kits are switched off or the kit is off the shelf", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		const delisted = await seedExamKit(u);
		await u.root.run((ctx) =>
			ctx.db.patch("kits", delisted, { shelf: "delisted" })
		);
		const closed = { code: "closed", ok: false };

		expect(
			await u.t.mutation(api.kits.install.add, {
				kitId: delisted,
				source: "shelf",
			})
		).toEqual(closed);
		vi.stubEnv("KITS_ENABLED", "false");
		expect(
			await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" })
		).toEqual(closed);
		expect(await kitTools(u)).toEqual([]);
	});

	it("earns the first kit badge", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);

		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });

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
	});
});

describe("an installed kit's page", () => {
	it("names each item's tool, keeps the copy when delisted, and marks gone content unavailable", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		const added = await u.t.mutation(api.kits.install.add, {
			kitId,
			source: "shelf",
		});
		const tools = await kitTools(u);
		await u.root.run(async (ctx) => {
			await ctx.db.patch("kits", kitId, { shelf: "delisted" });
			const reset = await ctx.db
				.query("exercises")
				.withIndex("by_title", (q) => q.eq("title", "reset"))
				.first();
			if (reset) {
				await ctx.db.patch("exercises", reset._id, { active: false });
			}
		});

		const page = await u.t.query(api.kits.page.get, { kitId });

		expect(page).toMatchObject({
			installed: {
				installId: added.ok ? added.installId : null,
				tools: tools.map((t) => ({
					itemKey: t.source.kind === "kit" ? t.source.itemKey : null,
					toolId: t._id,
				})),
			},
			kind: "shelf",
		});
		if (page.kind !== "shelf") {
			return;
		}
		expect(page.kit.items.map((i) => i.unavailable ?? false)).toEqual([
			true,
			false,
			false,
		]);
	});
});

describe("kits.mine.list", () => {
	it("lists installed kits, and reads as null when kits are switched off", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		expect(await u.t.query(api.kits.mine.list, {})).toEqual({
			complete: true,
			installed: [],
		});

		const added = await u.t.mutation(api.kits.install.add, {
			kitId,
			source: "shelf",
		});

		expect(await u.t.query(api.kits.mine.list, {})).toEqual({
			complete: true,
			installed: [
				{
					installId: added.ok ? added.installId : null,
					kit: expect.objectContaining({
						id: kitId,
						name: "Exam night, sorted",
					}),
				},
			],
		});
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await u.t.query(api.kits.mine.list, {})).toBeNull();
	});

	it("says it's cut short when taken-down kits leave older installs unread (#1236)", async () => {
		const u = await asNewUser();
		const added = await u.t.mutation(api.kits.install.add, {
			kitId: await seedExamKit(u),
			source: "shelf",
		});
		if (!added.ok) {
			throw new Error("couldn't add the kit");
		}
		await u.root.run(async (ctx) => {
			const install = await ctx.db.get("kit_installs", added.installId);
			if (!install) {
				throw new Error("no install");
			}
			const { _id, _creationTime, ...row } = install;
			await ctx.db.patch("kits", install.kitId, { shelf: "taken_down" });
			for (let i = 1; i <= 200; i++) {
				await ctx.db.insert("kit_installs", {
					...row,
					createdAt: install.createdAt + i,
				});
			}
		});

		expect(await u.t.query(api.kits.mine.list, {})).toEqual({
			complete: false,
			installed: [],
		});
	});
});

describe("memory.tools.markUsed", () => {
	it("marks a kit tool used and sends tool_used with coarse properties only", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });
		const [reset] = await kitTools(u);
		if (!reset) {
			throw new Error("no kit tool");
		}

		await u.t.mutation(api.memory.tools.markUsed, {
			signal: "exercise_finished",
			toolId: reset._id,
		});

		const after = await u.root.run((ctx) =>
			ctx.db.get("memory_items", reset._id)
		);
		expect(after?.usedAt).toBe(NOW);
		const used = captured.filter((c) => c.event === "tool_used");
		expect(used).toEqual([
			expect.objectContaining({
				properties: {
					from_stress_experiment: false,
					item_kind: "exercise",
					kit_source: "shelf",
					maker_type: "team",
					origin: "kit",
					plan: "free",
					signal: "exercise_finished",
				},
			}),
		]);
		expect(JSON.stringify(used)).not.toContain(kitId);
	});

	it("marks no kit tool while kits are switched off", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });
		const [reset] = await kitTools(u);
		if (!reset) {
			throw new Error("no kit tool");
		}
		vi.stubEnv("KITS_ENABLED", "false");

		await u.t.mutation(api.memory.tools.markUsed, {
			signal: "exercise_finished",
			toolId: reset._id,
		});

		const after = await u.root.run((ctx) =>
			ctx.db.get("memory_items", reset._id)
		);
		expect(after?.usedAt).toBeUndefined();
		expect(captured.filter((c) => c.event === "tool_used")).toEqual([]);
	});

	it("covers the person's own tools too", async () => {
		const u = await asNewUser();
		const own = await u.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: NOW,
				emotionalProfileId: u.profileId,
				importance: 0.6,
				lastSeenAt: NOW,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "A walk",
				tool: { steps: [], whenToUse: "After a long day" },
				type: "tool",
				version: 1,
			})
		);

		await u.t.mutation(api.memory.tools.markUsed, {
			signal: "read_finished",
			toolId: own,
		});

		expect(
			(await u.root.run((ctx) => ctx.db.get("memory_items", own)))?.usedAt
		).toBe(NOW);
		expect(captured.find((c) => c.event === "tool_used")?.properties).toEqual({
			from_stress_experiment: false,
			item_kind: "plain",
			origin: "own",
			plan: "free",
			signal: "read_finished",
		});
	});

	it("works once memory is back on for a kit added while it was off", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW);
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await u.root.finishAllScheduledFunctions(vi.runAllTimers);
		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });
		vi.setSystemTime(NOW + 60_000);
		await u.t.mutation(api.preferences.update, { personalMemoryEnabled: true });
		await u.root.finishAllScheduledFunctions(vi.runAllTimers);
		const [reset] = await kitTools(u);
		if (!reset) {
			throw new Error("no kit tool");
		}
		const at = Date.now();

		await u.t.mutation(api.memory.tools.markUsed, {
			signal: "exercise_finished",
			toolId: reset._id,
		});

		expect(
			(await u.root.run((ctx) => ctx.db.get("memory_items", reset._id)))?.usedAt
		).toBe(at);
	});

	it("works once memory is back on for a kit added before it went off", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW);
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });
		const added = await kitTools(u);
		await u.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await u.root.finishAllScheduledFunctions(vi.runAllTimers);
		vi.setSystemTime(NOW + 60_000);
		await u.t.mutation(api.preferences.update, { personalMemoryEnabled: true });
		await u.root.finishAllScheduledFunctions(vi.runAllTimers);
		const [reset] = await kitTools(u);
		if (!reset) {
			throw new Error("the purge took the kit's tools");
		}
		const at = Date.now();

		await u.t.mutation(api.memory.tools.markUsed, {
			signal: "exercise_finished",
			toolId: reset._id,
		});

		expect((await kitTools(u)).map((t) => t._id)).toEqual(
			added.map((t) => t._id)
		);
		expect(
			(await u.root.run((ctx) => ctx.db.get("memory_items", reset._id)))?.usedAt
		).toBe(at);
	});

	it("does nothing with personal memory off", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });
		const [reset] = await kitTools(u);
		if (!reset) {
			throw new Error("no kit tool");
		}
		await u.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) => q.eq("emotionalProfileId", u.profileId))
				.unique();
			if (prefs) {
				await ctx.db.patch("preferences", prefs._id, {
					personalMemoryEnabled: false,
				});
			}
		});

		await u.t.mutation(api.memory.tools.markUsed, {
			signal: "exercise_finished",
			toolId: reset._id,
		});

		expect(
			(await u.root.run((ctx) => ctx.db.get("memory_items", reset._id)))?.usedAt
		).toBeUndefined();
		expect(captured.filter((c) => c.event === "tool_used")).toEqual([]);
	});
});

describe("the memory profile", () => {
	it("never draws on kit tools", async () => {
		const u = await asNewUser();
		const kitId = await seedExamKit(u);
		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });
		const own = await u.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: NOW,
				emotionalProfileId: u.profileId,
				importance: 0.6,
				lastSeenAt: NOW,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Their brother Kofi lives in Accra.",
				type: "person",
				version: 1,
			})
		);

		const input = await u.root.query(internal.memory.profile.buildInput, {
			now: NOW,
			profileId: u.profileId,
		});

		expect(input?.items.map((i) => i.id)).toEqual([own]);
	});
	it("keeps a fact in the profile's input past 60 kits' tools added after it", async () => {
		const u = await asNewUser();
		const fact = await u.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: NOW,
				emotionalProfileId: u.profileId,
				importance: 0.6,
				lastSeenAt: NOW,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Their brother Kofi lives in Accra.",
				type: "person",
				version: 1,
			})
		);
		await seedKitTools(u.root, u.profileId, 500);

		const input = await u.root.query(internal.memory.profile.buildInput, {
			now: NOW,
			profileId: u.profileId,
		});

		expect(input?.items.map((i) => i.id)).toEqual([fact]);
	});
});

describe("What Xolace remembers", () => {
	it("never shows a kit's tool, and refuses to confirm, decline, correct or forget one", async () => {
		const u = await asNewUser();
		workpoolTest.register(u.root, "memoryWork");
		const kitId = await seedExamKit(u);
		await u.t.mutation(api.kits.install.add, { kitId, source: "shelf" });
		const [reset] = await kitTools(u);
		if (!reset) {
			throw new Error("no kit tool");
		}
		const own = await u.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: NOW,
				emotionalProfileId: u.profileId,
				importance: 0.6,
				lastSeenAt: NOW,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "A walk helps them.",
				tool: { steps: [], whenToUse: "After a long day" },
				type: "tool",
				version: 1,
			})
		);

		const page = await u.t.query(api.memory.remember.itemsPage, {
			now: NOW,
			paginationOpts: { cursor: null, numItems: 50 },
		});
		expect(page.page.map((i) => i.id)).toEqual([own]);

		const itemId = reset._id;
		for (const acting of [
			u.t.mutation(api.memory.remember.confirm, { itemId }),
			u.t.mutation(api.memory.remember.decline, { itemId }),
			u.t.mutation(api.memory.remember.correct, { itemId, text: "A run" }),
			u.t.mutation(api.memory.remember.forget, { itemId }),
		]) {
			await expect(acting).rejects.toMatchObject({
				data: { code: ERROR_CODES.memoryItemGone },
			});
		}
		await u.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [itemId],
			text: "breathing",
		});
		expect(
			await u.root.run((ctx) => ctx.db.get("memory_items", itemId))
		).toEqual(reset);
	});
});

describe("kits.mine.ids", () => {
	it("lists the kits they have a copy of, and the ones they made with or without one", async () => {
		const u = await asNewUser(1);
		const other = await asNewUser(2, u.root);
		const theirs = await seedExamKit(u);
		const made = await seedExamKit(u);
		await seedExamKit(u);
		await u.root.run((ctx) =>
			ctx.db.patch("kits", made, {
				makerType: "user",
				makerUserId: u.profileId,
			})
		);
		await u.t.mutation(api.kits.install.add, {
			kitId: theirs,
			source: "shelf",
		});

		expect(await u.t.query(api.kits.mine.ids, {})).toEqual({
			installed: [theirs],
			made: [made],
		});
		expect(await other.t.query(api.kits.mine.ids, {})).toEqual({
			installed: [],
			made: [],
		});
	});
});
