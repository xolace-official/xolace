import { describe, expect, it } from "vitest";
import { fixtureYou } from "@/features/you/home/dev/fixture-state";
import { fixtureShelf, fixtureSummary } from "@/features/you/home/dev/fixtures";
import {
	badgesRowView,
	chipsView,
	headerLoaded,
	heroView,
	patternRows,
	rankView,
	streakView,
} from "@/features/you/home/you-model";

describe("heroView", () => {
	it("welcomes someone with no moments yet", () => {
		const late = new Date(2026, 10, 12, 23, 30);
		expect(heroView(fixtureSummary("new"), late)).toMatchObject({
			isNew: true,
			since: null,
		});
	});
});

describe("streakView", () => {
	it("hides the best when it's the current run", () => {
		const summary = { ...fixtureSummary("regular"), longestStreak: 12 };
		expect(streakView(summary)?.best).toBeNull();
	});

	it("dashes the usual day under 5 moments", () => {
		const summary = { ...fixtureSummary("regular"), sessionCount: 4 };
		expect(streakView(summary)?.usualDay).toBe("—");
	});

	it("shows nothing before a moment, unless a freeze was earned another way", () => {
		const summary = fixtureSummary("new");
		expect(streakView(summary)).toBeNull();
		expect(streakView({ ...summary, streakFreezes: 1 })).not.toBeNull();
	});
});

describe("badgesRowView", () => {
	it("stacks the first three, pinned first", () => {
		const row = badgesRowView(fixtureShelf("regular", "many", 1));
		expect(row).toMatchObject({ count: 9, star: false });
		expect(row.medals.map((m) => m.id)).toEqual([
			"streak-10",
			"first-explore",
			"streak-5",
		]);
	});

	it("draws the star for exactly one badge, named", () => {
		expect(badgesRowView(fixtureShelf("new", "one", 0))).toMatchObject({
			star: true,
		});
	});
});

describe("insights gates", () => {
	it("shows chips from the first moment", () => {
		expect(chipsView(fixtureSummary("regular"))).toEqual([
			"tired",
			"overwhelmed",
			"hopeful",
		]);
		expect(chipsView(fixtureSummary("new"))).toEqual([]);
	});

	it("shows patterns from 3 moments and the rhythm from 5", () => {
		const evening = { dayOfWeek: 2, hourOfDay: 19 };
		expect(patternRows(2, "lighter", evening)).toEqual([]);
		expect(patternRows(3, "lighter", evening)).toHaveLength(1);
		expect(patternRows(5, "lighter", evening)).toHaveLength(2);
	});

	it("leaves out a mood with too little to say", () => {
		expect(patternRows(5, null, { dayOfWeek: 0, hourOfDay: 2 })).toHaveLength(
			1
		);
	});
});

describe("the fixture tab", () => {
	it("offers the Xolace+ row only to free users", () => {
		expect(fixtureYou({ plus: true }).state.plusRow).toBe(false);
		expect(fixtureYou({ plus: false }).state.plusRow).toBe(true);
	});
});

describe("rankView", () => {
	it("shows no percentile while still warming", () => {
		expect(rankView({ sessionCount: 9, status: "warming" }).pct).toBeNull();
	});
});

describe("headerLoaded", () => {
	const { state } = fixtureYou({ plus: false });

	it("waits for the hero, the streak and the badges row", () => {
		expect(headerLoaded(state)).toBe(true);
		expect(headerLoaded({ ...state, hero: undefined })).toBe(false);
		expect(headerLoaded({ ...state, streak: undefined })).toBe(false);
		expect(headerLoaded({ ...state, badges: undefined })).toBe(false);
	});

	it("counts no streak as loaded", () => {
		expect(headerLoaded({ ...state, streak: null })).toBe(true);
	});
});
