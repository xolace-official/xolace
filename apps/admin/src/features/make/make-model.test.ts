import { describe, expect, it } from "vitest";

import {
	ceilingFrom,
	type MakeSettings,
	makeAttention,
	planWarning,
	statusLine,
	usageLine,
} from "./make-model";

const SETTINGS: MakeSettings = {
	ceiling: { minutes: 1000 },
	make: { on: true },
	monthMinutes: 0,
	paused: null,
	planMinutes: 1100,
};

describe("ceilingFrom: the minutes typed into the ceiling field", () => {
	it.each([
		["400", 400],
		[" 1 ", 1],
		["50000", 50_000],
	])("takes %o", (text, minutes) => {
		expect(ceilingFrom(text)).toBe(minutes);
	});

	it.each(["", "0", "-5", "2.5", "50001", "1e3", "abc"])(
		"refuses %o: never removed, never nonsense",
		(text) => {
			expect(ceilingFrom(text)).toBeNull();
		}
	);
});

describe("planWarning: the ElevenLabs plan's minutes beside the ceiling", () => {
	it("names the plan's minutes under it", () => {
		expect(planWarning(1000, 1100)).toEqual({
			over: false,
			text: "The ElevenLabs plan has 1,100 music minutes a month.",
		});
	});

	it("warns when the ceiling is past the plan", () => {
		expect(planWarning(1200, 1100)).toEqual({
			over: true,
			text: "Past the ElevenLabs plan's 1,100 music minutes a month: pieces may fail once the plan runs out.",
		});
	});
});

describe("usageLine: month to date against the ceiling", () => {
	it("in minutes and a whole percent", () => {
		expect(usageLine({ ...SETTINGS, monthMinutes: 842.5 })).toBe(
			"842.5 of 1,000 minutes this month (84%)"
		);
	});
});

describe("statusLine: whether makers can make", () => {
	it.each([
		[SETTINGS, "On: makers can make pieces."],
		[
			{ ...SETTINGS, make: { on: false }, paused: "switch" as const },
			"Paused by the switch: no one can start a piece.",
		],
		[
			{ ...SETTINGS, monthMinutes: 998, paused: "ceiling" as const },
			"Paused by the ceiling: fewer than 3 minutes left this month.",
		],
	])("%#", (settings, line) => {
		expect(statusLine(settings)).toBe(line);
	});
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
