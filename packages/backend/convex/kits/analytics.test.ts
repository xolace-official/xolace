// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, ragMock, revenuecatMock } from "../test/mocks.helpers";
import { captureKit } from "./analytics";

interface Captured {
	distinctId?: string;
	event: string;
	properties?: Record<string, unknown>;
}

const h = vi.hoisted(() => ({
	attempted: [] as string[],
	captured: [] as Captured[],
	down: false,
}));

vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, args: Captured) => {
			h.attempted.push(args.event);
			if (h.down) {
				return Promise.reject(new Error("posthog down"));
			}
			h.captured.push(args);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../rag", () => ragMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const NOW = Date.UTC(2026, 11, 20, 12);
const KIT_INSTALLED = {
	install_source: "shelf",
	item_count: 3,
	kit_source: "shelf",
	maker_type: "team",
} as const;

beforeEach(() => {
	h.attempted = [];
	h.captured = [];
	h.down = false;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

const teamKit = (u: SeededUser) =>
	u.root.mutation(internal.kits.seed.seedTeamKit, {
		coverKey: "dawn",
		forWhen: "The night before an exam",
		items: [
			"Ten minutes away",
			"Phone in another room",
			"Walk round the block",
		].map((name) => ({
			howToTell: "You can start the next page",
			kind: "plain" as const,
			name,
			steps: ["One step"],
			whenToUse: "When revision stops going in",
		})),
		name: "Exam night, sorted",
		needs: [{ label: "Exams", slug: "exams" }],
		section: { line: "What helps", title: "Kits for exam season" },
	});

describe("captureKit", () => {
	it("drops any key outside the event's allowlist", async () => {
		const u = await asNewUser();
		await u.root.run(async (ctx) => {
			await captureKit(ctx, "kit_installed", u.profileId, {
				...KIT_INSTALLED,
				...({ kitId: "k1", need: "exams" } as object),
			});
		});

		expect(h.captured).toEqual([
			{
				distinctId: u.profileId,
				event: "kit_installed",
				properties: KIT_INSTALLED,
			},
		]);
	});

	it("never sends an event carrying a crisis, under any key", async () => {
		const u = await asNewUser();
		await u.root.run(async (ctx) => {
			await captureKit(ctx, "kit_installed", u.profileId, {
				...KIT_INSTALLED,
				maker_type: "crisis" as "team",
			});
		});

		expect(h.captured).toEqual([]);
	});

	it("never fails the add it rides in", async () => {
		const u = await asNewUser();
		const kitId = await teamKit(u);
		h.down = true;

		const added = await u.t.mutation(api.kits.install.add, {
			kitId,
			source: "shelf",
		});

		expect(added).toMatchObject({ existing: false, ok: true });
		const installs = await u.root.run((ctx) =>
			ctx.db.query("kit_installs").collect()
		);
		expect(installs).toHaveLength(1);
		expect(h.attempted).toEqual(["kit_installed"]);
	});
});
