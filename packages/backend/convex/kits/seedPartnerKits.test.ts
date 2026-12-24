// @vitest-environment edge-runtime
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { KIT_LIMITS } from "../lib/shared";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser } from "../test/harness.helpers";
import { keptKit } from "./kept";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: { capture: () => Promise.resolve() },
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

const NOW = Date.UTC(2026, 11, 20, 12);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

it("brings all it needs to an empty deployment, once, within a kit's limits", async () => {
	const u = await asNewUser();
	await u.root.run((ctx) =>
		ctx.db.insert("kit_needs", {
			active: true,
			label: "New place",
			order: 0,
			slug: "new_place",
			updatedAt: NOW,
			updatedBy: "admin",
		})
	);

	const first = await u.root.mutation(internal.kits.seedPartnerKits.run, {});
	const again = await u.root.mutation(internal.kits.seedPartnerKits.run, {});

	expect(first.skipped).toEqual([]);
	expect(again).toEqual({ added: [], skipped: first.added });

	const shelf = await u.t.query(api.kits.shelf.browse, {});
	expect(shelf?.fromXolacersAndPartners).toHaveLength(first.added.length);
	expect(shelf?.needs.length).toBeGreaterThan(1);
	const labels = shelf?.needs.map(({ label }) => label) ?? [];
	expect(new Set(labels).size).toBe(labels.length);
	const section = await u.t.query(api.kits.shelf.section, { now: NOW });
	expect(section?.kits).toHaveLength(first.added.length);

	const versions = await u.root.run((ctx) =>
		ctx.db.query("kit_versions").collect()
	);
	for (const version of versions) {
		expect(keptKit(version, ({ itemKey }) => itemKey ?? "")).not.toBeNull();
		expect(version.needs.length).toBeLessThanOrEqual(KIT_LIMITS.needsMax);
	}
});

it("refuses to run in production", async () => {
	const u = await asNewUser();
	vi.stubEnv("CONVEX_ENV", "production");
	await expectCode(
		() => u.root.mutation(internal.kits.seedPartnerKits.run, {}),
		"invalid_seed"
	);
});
