import { describe, expect, it } from "vitest";
import { MATCH, RECENT } from "./dev/fixtures";
import {
	bridgeShows,
	cardsOf,
	firstOf,
	liveCounts,
	othersOf,
	recount,
	resultsOf,
	wantsRecent,
} from "./peer-reflection-model";

/** The first cards shown for `results`, failing the test when there are none. */
function shownFirst(results: ReturnType<typeof resultsOf>) {
	const shown = firstOf(results, {});
	if (!shown) {
		throw new Error("Expected the first cards to show");
	}
	return shown;
}

describe("resultsOf", () => {
	it("shows the session's matches first", () => {
		expect(resultsOf(MATCH, undefined)).toEqual({
			rows: MATCH,
			set: "match",
			status: "ready",
		});
	});

	it("falls back to recent ones", () => {
		expect(resultsOf([], RECENT)).toMatchObject({
			rows: RECENT,
			set: "recent",
		});
	});

	it("is none yet when there are neither", () => {
		expect(resultsOf([], [])).toEqual({
			rows: [],
			set: "none",
			status: "ready",
		});
	});
});

describe("firstOf", () => {
	it("leaves out reflections put away on an earlier visit", () => {
		const kept = firstOf(resultsOf(MATCH, undefined), {
			m2: "hidden",
			m4: "reported",
		});
		expect(kept?.rows.map((r) => r._id)).toEqual(["m1", "m3"]);
		expect(kept?.set).toBe("match");
	});
});

describe("liveCounts", () => {
	const first = shownFirst(resultsOf(MATCH, undefined));

	it("never reshuffles: a new match or a reflection leaving keeps the cards in place", () => {
		const shown = liveCounts(first, [MATCH[2], RECENT[0], MATCH[0]]);
		expect(shown.set).toBe("match");
		expect(shown.rows.map((r) => r._id)).toEqual(["m1", "m2", "m3", "m4"]);
	});

	it("keeps a recent visit's counts live once a close match turns up", () => {
		const kept = shownFirst(resultsOf([], RECENT));
		const later = recount(RECENT, RECENT[1]._id, true);
		const shown = liveCounts(kept, MATCH, later);
		expect(shown.set).toBe("recent");
		expect(shown.rows[1].resonanceCount).toBe(RECENT[1].resonanceCount + 1);
	});
});

describe("wantsRecent", () => {
	it("asks once nothing matches", () => {
		expect(wantsRecent(null, [])).toBe(true);
	});

	it("keeps asking while the visit shows recent ones, after a match turns up", () => {
		const kept = firstOf(resultsOf([], RECENT), {});
		expect(wantsRecent(kept, MATCH)).toBe(true);
	});
});

describe("othersOf (board youLabel: count − 1 once you're in)", () => {
	it("leaves you out once you have", () => {
		expect(othersOf(13, true)).toBe(12);
	});
});

describe("cardsOf", () => {
	it("joins rows, your answers and the cards put away", () => {
		const cards = cardsOf(
			recount(MATCH, "m1", true),
			{ m1: true },
			{ m2: "hidden" }
		);
		expect(cards[0]).toEqual({
			gone: null,
			id: "m1",
			on: true,
			others: 12,
			text: MATCH[0].displayText,
		});
		expect(cards[1]).toMatchObject({ gone: "hidden", on: false, others: 8 });
	});
});

describe("the optimistic flip", () => {
	it("moves the count with you, and keeps the label right through it", () => {
		const rows = recount(MATCH, "m1", true);
		expect(rows[0].resonanceCount).toBe(13);
		expect(othersOf(rows[0].resonanceCount, true)).toBe(12);
		expect(recount(rows, "m1", false)[0].resonanceCount).toBe(12);
	});
});

describe("bridgeShows", () => {
	it("shows only when session end will offer to leave yours", () => {
		expect(bridgeShows("It’s been a lot")).toBe(true);
		expect(bridgeShows("  ")).toBe(false);
		expect(bridgeShows(undefined)).toBe(false);
	});
});
