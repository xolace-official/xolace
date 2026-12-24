// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	asAdmin,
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
});
