import { describe, expect, it } from "vitest";

import { ceilingFrom, type MakeSettings, makeAttention } from "./make-model";

const SETTINGS: MakeSettings = {
	ceiling: { minutes: 1000 },
	make: { on: true },
	monthMinutes: 0,
	paused: null,
	planMinutes: 1100,
};

describe("ceilingFrom: the minutes typed into the ceiling field", () => {
	it.each(["", "0", "-5", "2.5", "50001", "1e3", "abc"])(
		"refuses %o: never removed, never nonsense",
		(text) => {
			expect(ceilingFrom(text)).toBeNull();
		}
	);
});

describe("makeAttention: the Overview's Make items (#1003)", () => {
	it("nothing while Make is on and under 80% of the ceiling", () => {
		expect(makeAttention({ ...SETTINGS, monthMinutes: 800 })).toEqual([]);
	});

	it("month to date past 80% of the ceiling", () => {
		expect(makeAttention({ ...SETTINGS, monthMinutes: 800.5 })).toEqual([
			{
				href: "/make",
				id: "make-ceiling",
				kind: "make",
				reason: "800.5 of 1,000 minutes this month (80%)",
				title: "Past 80% of the monthly ceiling",
			},
		]);
	});

	it("Make paused by the switch, beside the ceiling item", () => {
		const items = makeAttention({
			...SETTINGS,
			make: { on: false },
			monthMinutes: 900,
			paused: "switch",
		});
		expect(items.map((item) => item.id)).toEqual([
			"make-paused",
			"make-ceiling",
		]);
		expect(items[0]).toEqual({
			href: "/make",
			id: "make-paused",
			kind: "make",
			reason: "Paused by the switch: no one can start a piece.",
			title: "Make is paused",
		});
	});

	it("paused by the ceiling: one item, with the month's minutes", () => {
		expect(
			makeAttention({ ...SETTINGS, monthMinutes: 998, paused: "ceiling" })
		).toEqual([
			{
				href: "/make",
				id: "make-paused",
				kind: "make",
				reason: "998 of 1,000 minutes this month (99%)",
				title: "Make is paused by the ceiling",
			},
		]);
	});
});
