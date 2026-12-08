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
const love: D = {
	compounding: null,
	domain: "love",
	lastSeenAt: null,
	state: "settled",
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

	it("hides the trend in a quiet week", () => {
		const quiet = steadinessCard(
			{ domains: [work, love], overall: 50, overallTrend: null },
			true,
			NOW
		);
		expect(quiet.lit && quiet.trend).toBeNull();
	});

	it("mutes a quiet part", () => {
		const card = steadinessCard(
			{ domains: [{ ...love, lastSeenAt: 1 }], overall: null },
			true,
			NOW
		);
		expect(card.parts[0]).toMatchObject({ tone: "muted" });
	});

	it("isn't lit before two known parts, and counts the one so far", () => {
		expect(
			steadinessCard(
				{ domains: [{ ...love, state: "unlocked" }, self], overall: null },
				false,
				NOW
			)
		).toMatchObject({ known: 1, lit: false });
		const none = steadinessCard({ domains: [], overall: null }, false, NOW);
		expect(none).toEqual({ known: 0, lit: false, parts: [] });
	});

	it("counts a known part that has gone quiet, as the server does", () => {
		const quiet = {
			...love,
			lastSeenAt: NOW.getTime(),
			state: "unlocked" as const,
		};
		const card = steadinessCard(
			{ domains: [quiet, self], overall: null },
			false,
			NOW
		);
		expect(card.lit).toBe(false);
		expect(card.lit ? null : card.known).toBe(1);
	});
});
