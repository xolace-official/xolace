// @vitest-environment edge-runtime
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { KIT_SHELF_LIMITS } from "../lib/shared";
import { becomeXolacer } from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	asUnauthed,
	asUser,
	makeIdentity,
} from "../test/harness.helpers";

// What can go wrong (#1237): the app orders kits its own way, or shows a hidden
// need; a kit that left the shelf stays on a rail; a re-tag leaves no trace, or
// makes a new version. `admin.test.ts` covers who is refused.

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: { capture: () => Promise.resolve() },
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());

const NOW = Date.UTC(2026, 11, 20, 12);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

type Root = ReturnType<typeof asUnauthed>;

function setUp() {
	const root = asUnauthed();
	return { admin: asAdmin(1, root), root, user: asUser(2, root) };
}

/** A kit on the shelf, unplaced, with one version. */
async function onShelf(
	root: Root,
	name: string,
	kit: Partial<Doc<"kits">> = {}
): Promise<Id<"kits">> {
	return await root.run(async (ctx) => {
		const kitId = await ctx.db.insert("kits", {
			coverKey: "dawn",
			createdAt: NOW,
			makerType: "team",
			needs: ["exams"],
			shelf: "listed",
			...kit,
		});
		const liveVersionId = await ctx.db.insert("kit_versions", {
			coverKey: "dawn",
			createdAt: NOW,
			forWhen: "The night before",
			items: [],
			kitId,
			language: "en",
			name,
			needs: kit.needs ?? ["exams"],
			number: 1,
		});
		await ctx.db.patch("kits", kitId, { liveVersionId });
		return kitId;
	});
}

type Admin = ReturnType<typeof asAdmin>;
const addNeeds = async (admin: Admin, ...labels: string[]) => {
	for (const label of labels) {
		await admin.mutation(api.admin.kitShelf.addNeed, {
			label,
			slug: label.toLowerCase(),
		});
	}
};

const names = (kits: { name: string }[] | null | undefined) =>
	kits?.map((kit) => kit.name);

describe("the shelf's order", () => {
	it("is the team's everywhere, with a kit they haven't placed last", async () => {
		const { admin, root, user } = setUp();
		await addNeeds(admin, "Exams");
		const student = { makerType: "user" as const };
		const a = await onShelf(root, "A", student);
		const b = await onShelf(root, "B", student);
		const c = await onShelf(root, "C", student);
		await admin.mutation(api.admin.kitShelf.setOrder, { kitIds: [c, a, b] });
		await onShelf(root, "New", student);

		const order = ["C", "A", "B", "New"];
		expect(
			names(await user.query(api.kits.shelf.forNeed, { need: "exams" }))
		).toEqual(order);
		expect(
			names((await user.query(api.kits.shelf.browse, {}))?.fromStudents)
		).toEqual(order);
		const curated = await admin.query(api.admin.kitShelf.get, {});
		expect(names(curated.kits)).toEqual(order);
		expect(curated.kits.map((kit) => kit.placed)).toEqual([
			true,
			true,
			true,
			false,
		]);
		expect(curated.orderChange).toEqual({
			at: NOW,
			by: makeIdentity(1).subject,
		});
	});

	it("keeps a kit placed by someone else after the ones just ordered", async () => {
		const { admin, root } = setUp();
		const a = await onShelf(root, "A");
		const b = await onShelf(root, "B");
		const c = await onShelf(root, "C", { shelfRank: 0 });
		const gone = await onShelf(root, "Gone", { shelf: "delisted" });

		await admin.mutation(api.admin.kitShelf.setOrder, {
			kitIds: [b, gone, a],
		});

		const { kits } = await admin.query(api.admin.kitShelf.get, {});
		expect(kits.map((kit) => kit.id)).toEqual([b, a, c]);
	});
});

describe("the shelf under All", () => {
	it("splits kits by who made them, with the newest listed first", async () => {
		const { root, user } = setUp();
		await onShelf(root, "Student", { listedAt: 1, makerType: "user" });
		const xolacer = await asNewUser(5, root);
		await becomeXolacer(xolacer);
		await onShelf(root, "Xolacer", {
			listedAt: 3,
			makerType: "xolacer",
			makerUserId: xolacer.profileId,
		});
		await onShelf(root, "Partner", { listedAt: 2, makerType: "partner" });
		await onShelf(root, "Off", { listedAt: 4, shelf: "delisted" });

		const shelf = await user.query(api.kits.shelf.browse, {});

		expect(names(shelf?.fromStudents)).toEqual(["Student"]);
		expect(names(shelf?.fromXolacersAndPartners)).toEqual([
			"Xolacer",
			"Partner",
		]);
		expect(names(shelf?.newest)).toEqual(["Xolacer", "Partner", "Student"]);
		expect(shelf?.season).toBeUndefined();
	});

	it("fills a rail past the kits that don't belong on it", async () => {
		const { root, user } = setUp();
		for (let n = 0; n < KIT_SHELF_LIMITS.kitsPerRail + 2; n += 1) {
			await onShelf(root, `Team ${n}`);
		}
		await onShelf(root, "Student", { makerType: "user" });

		const shelf = await user.query(api.kits.shelf.browse, {});

		expect(names(shelf?.fromStudents)).toEqual(["Student"]);
		expect(shelf?.newest).toHaveLength(KIT_SHELF_LIMITS.kitsPerRail);
	});

	it("is closed while kits are switched off", async () => {
		const { admin, user } = setUp();
		await addNeeds(admin, "Exams");
		vi.stubEnv("KITS_ENABLED", "false");

		expect(await user.query(api.kits.shelf.browse, {})).toBeNull();
		expect(
			await user.query(api.kits.shelf.forNeed, { need: "exams" })
		).toBeNull();
	});
});

describe("the season's pick", () => {
	it("shows on Explore and the shelf once it has a title, each saying who set it", async () => {
		const { admin, root, user } = setUp();
		const other = asAdmin(3, root);
		const a = await onShelf(root, "A");
		const b = await onShelf(root, "B");
		await admin.mutation(api.admin.kitShelf.setSeasonPick, {
			kitIds: [b, a],
		});
		expect(await user.query(api.kits.shelf.section, {})).toBeNull();
		expect(
			(await user.query(api.kits.shelf.browse, {}))?.season
		).toBeUndefined();

		vi.setSystemTime(NOW + 1000);
		await other.mutation(api.admin.kitShelf.setSection, {
			line: "What helps ",
			title: " Kits for exam season",
		});

		const section = await user.query(api.kits.shelf.section, {});
		expect(section).toMatchObject({
			line: "What helps",
			title: "Kits for exam season",
		});
		expect(names(section?.kits)).toEqual(["B", "A"]);
		const { season } = (await user.query(api.kits.shelf.browse, {})) ?? {};
		expect(season?.title).toBe("Kits for exam season");
		expect(names(season?.kits)).toEqual(["B", "A"]);
		expect(await admin.query(api.admin.kitShelf.get, {})).toMatchObject({
			season: { change: { at: NOW, by: makeIdentity(1).subject } },
			section: { change: { at: NOW + 1000, by: makeIdentity(3).subject } },
		});
	});

	it("keeps a kit that left the shelf, unseen by the app, but takes no new one", async () => {
		const { admin, root, user } = setUp();
		const a = await onShelf(root, "A");
		const b = await onShelf(root, "B");
		const off = await onShelf(root, "Off", { shelf: "delisted" });
		await admin.mutation(api.admin.kitShelf.setSection, {
			line: "What helps",
			title: "Kits",
		});
		await admin.mutation(api.admin.kitShelf.setSeasonPick, { kitIds: [a, b] });
		await root.run((ctx) => ctx.db.patch("kits", a, { shelf: "delisted" }));

		await admin.mutation(api.admin.kitShelf.setSeasonPick, { kitIds: [b, a] });
		await expect(
			admin.mutation(api.admin.kitShelf.setSeasonPick, { kitIds: [b, off] })
		).rejects.toThrow("Only a kit on the shelf");

		expect(names((await user.query(api.kits.shelf.section, {}))?.kits)).toEqual(
			["B"]
		);
		const { season } = await admin.query(api.admin.kitShelf.get, {});
		expect(season.kits.map((kit) => [kit.name, kit.onShelf])).toEqual([
			["B", true],
			["A", false],
		]);
	});

	it("gives Explore's section the shelf in order once all of it has left", async () => {
		const { admin, root, user } = setUp();
		const picked = await onShelf(root, "Picked");
		await onShelf(root, "Still here");
		await admin.mutation(api.admin.kitShelf.setSection, {
			line: "What helps",
			title: "Kits",
		});
		await admin.mutation(api.admin.kitShelf.setSeasonPick, {
			kitIds: [picked],
		});
		await root.run((ctx) =>
			ctx.db.patch("kits", picked, { shelf: "delisted" })
		);

		expect(names((await user.query(api.kits.shelf.section, {}))?.kits)).toEqual(
			["Still here"]
		);
	});
});

describe("needs", () => {
	it("are added last, renamed and reordered, and the shelf's chips follow", async () => {
		const { admin, user } = setUp();
		await addNeeds(admin, "Exams", "Sleep", "Breakup");
		await admin.mutation(api.admin.kitShelf.updateNeed, {
			label: "Can't sleep",
			slug: "sleep",
		});
		await admin.mutation(api.admin.kitShelf.setNeedOrder, {
			slugs: ["breakup", "sleep"],
		});

		expect((await user.query(api.kits.shelf.browse, {}))?.needs).toEqual([
			{ label: "Breakup", slug: "breakup" },
			{ label: "Can't sleep", slug: "sleep" },
			{ label: "Exams", slug: "exams" },
		]);
	});

	it("are gone from the shelf and its kits once hidden, and come back", async () => {
		const { admin, root, user } = setUp();
		await addNeeds(admin, "Exams", "Sleep");
		await onShelf(root, "A", { needs: ["exams", "sleep", "never_added"] });
		const hide = (active: boolean) =>
			admin.mutation(api.admin.kitShelf.updateNeed, { active, slug: "exams" });
		const read = async () => {
			const shelf = await user.query(api.kits.shelf.browse, {});
			return {
				card: shelf?.newest[0]?.needs.map((need) => need.slug),
				chips: shelf?.needs.map((need) => need.slug),
				list: names(
					await user.query(api.kits.shelf.forNeed, { need: "exams" })
				),
			};
		};

		await hide(false);
		expect(await read()).toEqual({
			card: ["sleep"],
			chips: ["sleep"],
			list: undefined,
		});
		await hide(true);
		expect(await read()).toEqual({
			card: ["exams", "sleep"],
			chips: ["exams", "sleep"],
			list: ["A"],
		});
	});

	it("refuses a slug that's taken or malformed, and a label that won't fit", async () => {
		const { admin } = setUp();
		await addNeeds(admin, "Exams");
		const add = (need: FunctionArgs<typeof api.admin.kitShelf.addNeed>) =>
			admin.mutation(api.admin.kitShelf.addNeed, need);

		await expect(add({ label: "Finals", slug: "exams" })).rejects.toThrow(
			"already a need"
		);
		await expect(add({ label: "Finals", slug: "Fin als" })).rejects.toThrow(
			"not a valid slug"
		);
		await expect(add({ label: "  ", slug: "blank" })).rejects.toThrow(
			"1 to 24 characters"
		);
	});
});

describe("re-tagging a kit", () => {
	const versions = (root: Root) =>
		root.run((ctx) => ctx.db.query("kit_versions").collect());
	const log = (root: Root) =>
		root.run((ctx) => ctx.db.query("admin_audit_log").collect());

	it("moves it to another need with an audit row and no new version", async () => {
		const { admin, root, user } = setUp();
		await addNeeds(admin, "Exams", "Sleep");
		const kitId = await onShelf(root, "A");
		const before = await versions(root);

		await admin.mutation(api.admin.kitShelf.retagKit, {
			kitId,
			needs: ["sleep"],
		});

		expect(
			names(await user.query(api.kits.shelf.forNeed, { need: "sleep" }))
		).toEqual(["A"]);
		expect(await user.query(api.kits.shelf.forNeed, { need: "exams" })).toEqual(
			[]
		);
		expect(await versions(root)).toEqual(before);
		expect(await log(root)).toEqual([
			expect.objectContaining({
				action: "kit_needs_retag",
				adminClerkUserId: makeIdentity(1).subject,
				at: NOW,
				kitId,
				kitNeeds: { from: ["exams"], to: ["sleep"] },
			}),
		]);
	});

	it("refuses none, too many, or a hidden need it isn't under yet", async () => {
		const { admin, root } = setUp();
		await addNeeds(admin, "Exams", "Sleep", "Breakup", "Money");
		await admin.mutation(api.admin.kitShelf.updateNeed, {
			active: false,
			slug: "sleep",
		});
		await admin.mutation(api.admin.kitShelf.updateNeed, {
			active: false,
			slug: "exams",
		});
		const kitId = await onShelf(root, "A");
		const retag = (needs: string[]) =>
			admin.mutation(api.admin.kitShelf.retagKit, { kitId, needs });

		await expect(retag([])).rejects.toThrow("1 to 3 needs");
		await expect(retag(["exams", "breakup", "money", "sleep"])).rejects.toThrow(
			"1 to 3 needs"
		);
		await expect(retag(["sleep"])).rejects.toThrow("isn't a need on the shelf");
		await expect(retag(["breakup", "breakup"])).rejects.toThrow("twice");
		expect(await log(root)).toEqual([]);
		await retag(["exams", "money"]);
		expect(await log(root)).toHaveLength(1);
	});

	it("leaves a kit that isn't on the shelf to its maker", async () => {
		const { admin, root } = setUp();
		await addNeeds(admin, "Exams", "Sleep");
		const kitId = await onShelf(root, "Draft", { shelf: "none" });

		await expect(
			admin.mutation(api.admin.kitShelf.retagKit, { kitId, needs: ["sleep"] })
		).rejects.toThrow("isn't on the shelf");
	});
});
