// @vitest-environment edge-runtime

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { aggregatesMock, posthogMock, revenuecatMock } from "./mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

async function seedReset(user: SeededUser, active: boolean) {
	const now = Date.now();
	await user.root.run((ctx) =>
		ctx.db.insert("exercises", {
			active,
			createdAt: now,
			estimatedMinutes: 2,
			intensityRange: { max: 10, min: 0 },
			steps: [{ content: "Breathe in.", order: 1, type: "breath" }],
			targetEmotions: [],
			title: "reset",
			type: "breathing",
			updatedAt: now,
		})
	);
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("exercises.completeStandalone", () => {
	it("rejects a signed-out call", async () => {
		const user = await asNewUser();
		await seedReset(user, true);
		await expect(
			user.root.mutation(api.exercises.completeStandalone, { title: "reset" })
		).rejects.toThrow();
	});
});
