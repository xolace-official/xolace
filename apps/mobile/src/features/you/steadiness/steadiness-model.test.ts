import { describe, expect, it } from "vitest";
import {
	fixtureSteadiness,
	ST_NOW,
} from "@/features/you/steadiness/dev/steadiness-fixtures";
import {
	asksFreeView,
	dialOf,
	partsOf,
	steadinessAccess,
	tapOf,
} from "@/features/you/steadiness/steadiness-model";

const plus = partsOf(fixtureSteadiness({ plus: true }), true, ST_NOW);
const free = partsOf(fixtureSteadiness({ plus: false }), false, ST_NOW);
const byDomain = (parts: typeof plus, d: string) =>
	parts.find((p) => p.domain === d);

describe("dialOf", () => {
	it("shows free users the number, never the change", () => {
		const dial = dialOf(fixtureSteadiness({ plus: false }), false, ST_NOW);
		expect(dial).toMatchObject({
			noticed: [],
			trend: null,
		});
	});
});

describe("partsOf, free", () => {
	it("shows no number, only the stage word", () => {
		expect(free.every((p) => p.value === null && p.trend === null)).toBe(true);
		expect(free.every((p) => p.noticed.length === 0)).toBe(true);
	});
});

describe("picking parts", () => {
	it("selects in the grid, opens in the list, peeks for free, skips warming", () => {
		const work = byDomain(plus, "work");
		const self = byDomain(plus, "self");
		const freeLove = byDomain(free, "love");
		const freeWork = byDomain(free, "work");
		if (!(work && self && freeLove && freeWork)) {
			throw new Error("fixture changed");
		}
		expect(tapOf(work, true, "grid")).toBe("select");
		expect(tapOf(work, true, "list")).toBe("toggle-open");
		expect(tapOf(self, true, "grid")).toBe("none");
		expect(tapOf(freeLove, false, "grid")).toBe("toggle-peek");
		expect(tapOf(freeLove, false, "list")).toBe("none");
		expect(tapOf(freeWork, false, "list")).toBe("toggle-peek");
	});

	it("opens no locked card while a new purchase reaches the server", () => {
		const freeWork = byDomain(free, "work");
		if (!freeWork) {
			throw new Error("fixture changed");
		}
		expect(tapOf(freeWork, false, "grid", false)).toBe("none");
		expect(tapOf(freeWork, false, "list", false)).toBe("none");
	});
});

describe("Xolace+ access on Steadiness", () => {
	it("asks for no view while Xolace+ loads, so the free one never flashes", () => {
		expect(asksFreeView("loading", undefined)).toBe(false);
		expect(asksFreeView("free", undefined)).toBe(true);
	});

	it("on Xolace+, falls back to the free view only once the server says it has no Plus view", () => {
		expect(asksFreeView("plus", undefined)).toBe(false);
		expect(asksFreeView("plus", {})).toBe(false);
		expect(asksFreeView("plus", null)).toBe(true);
	});

	it("holds the upsell back until the account is known to be free", () => {
		expect(steadinessAccess("loading", false).upsell).toBe(false);
		expect(steadinessAccess("free", false)).toEqual({
			doors: true,
			upsell: true,
		});
		expect(steadinessAccess("free", true).upsell).toBe(false);
		expect(steadinessAccess("plus", true)).toEqual({
			doors: false,
			upsell: false,
		});
	});
});
