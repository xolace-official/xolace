// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, ragMock, revenuecatMock } from "../test/mocks.helpers";
import { captureMemory } from "./analytics";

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
const TOOL_USED = {
	from_stress_experiment: false,
	item_kind: "plain",
	origin: "own",
	plan: "free",
	signal: "did_it",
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

const ownTool = (u: SeededUser): Promise<Id<"memory_items">> =>
	u.root.run((ctx) =>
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
			text: "A walk round the block",
			tool: { steps: [], whenToUse: "When work gets loud" },
			type: "tool",
			version: 1,
		})
	);

describe("captureMemory", () => {
	it("drops any key outside the event's allowlist", async () => {
		const u = await asNewUser();
		await u.root.run(async (ctx) => {
			await captureMemory(ctx, "tool_used", u.profileId, {
				...TOOL_USED,
				...({ text: "A walk round the block", toolId: "t1" } as object),
			});
		});

		expect(h.captured).toEqual([
			{ distinctId: u.profileId, event: "tool_used", properties: TOOL_USED },
		]);
	});

	it("never sends an event carrying a crisis, under any key", async () => {
		const u = await asNewUser();
		await u.root.run(async (ctx) => {
			await captureMemory(ctx, "tool_used", u.profileId, {
				...TOOL_USED,
				item_kind: "crisis" as "plain",
			});
		});

		expect(h.captured).toEqual([]);
	});

	it("never fails the mark it rides in", async () => {
		const u = await asNewUser();
		const toolId = await ownTool(u);
		h.down = true;

		await u.t.mutation(api.memory.tools.markUsed, {
			signal: "read_finished",
			toolId,
		});

		expect(
			(await u.root.run((ctx) => ctx.db.get("memory_items", toolId)))?.usedAt
		).toBe(NOW);
		expect(h.attempted).toEqual(["tool_used"]);
	});
});
