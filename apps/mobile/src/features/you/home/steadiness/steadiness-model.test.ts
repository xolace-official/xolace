import { describe, expect, it } from "vitest";
import {
	type InsightsView,
	steadinessCard,
} from "@/features/you/home/steadiness/steadiness-model";

const NOW = new Date(2026, 10, 12);
type D = InsightsView["domains"][number];
const work: D = {
	compounding: "compounding",
	domain: "work",
	lastSeenAt: null,
	state: "settled",
};
const health: D = {
	compounding: "easing",
	domain: "health",
	lastSeenAt: null,
	state: "unlocked",
};
const self: D = { domain: "self", lastSeenAt: null, state: "warming" };

describe("steadinessCard", () => {
	it("gives free users the stage words and a locked trend", () => {
		const card = steadinessCard(
			{ domains: [work, health, self], overall: 68 },
			false,
			NOW
		);
		expect(card.lit && card.trend).toEqual({ kind: "locked" });
	});
});
