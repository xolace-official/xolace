// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

const NOW = Date.UTC(2026, 11, 20, 12);
const SECTION = {
	line: "What helps, from people who've been there",
	title: "Kits for exam season",
};

beforeEach(() => {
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
