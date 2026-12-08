import { describe, expect, it } from "vitest";
import {
	badgesView,
	freezeView,
	opensWidgetSetup,
	pinRefused,
} from "@/features/achievements/badges/badges-model";
import { OVERVIEW, SHELF } from "@/features/achievements/dev/fixtures";

const view = badgesView(OVERVIEW);
const badge = (id: string) => {
	const b = view.byId.get(id);
	if (!b) {
		throw new Error(`no ${id} in the fixture`);
	}
	return b;
};

describe("badgesView", () => {
	it("gives only the next rung its progress", () => {
		expect(badge("streak-14").progress?.share).toBeCloseTo(12 / 14);
		expect(badge("streak-21").progress).toBeUndefined();
	});
});

describe("pins", () => {
	it("refuses a fourth pin, never an unpin", () => {
		expect(pinRefused(badge("showing-up-10"), 3)).toBe(true);
		expect(pinRefused(badge("showing-up-10"), 2)).toBe(false);
		expect(pinRefused(badge("streak-10"), 3)).toBe(false);
	});
});

describe("freezeView", () => {
	it("refuses at the cap, holding two", () => {
		expect(freezeView(SHELF)).toEqual({
			buy: "Buy a freeze · 50",
			line: "You're holding the max of 2 freezes.",
			reason: "You're holding the max of 2 freezes.",
		});
	});

	it("says how many it holds when a buy is open", () => {
		expect(freezeView({ ...SHELF, freezes: 1 })).toMatchObject({
			line: "Covers one missed day · you hold 1 of 2",
			reason: null,
		});
	});

	it("puts an ended streak first, then sparks short, as buyFreeze checks", () => {
		expect(
			freezeView({ ...SHELF, balance: 10, streakLapsed: true }).reason
		).toBe("Your streak ended. Show up today, then buy one.");
		expect(freezeView({ ...SHELF, balance: 49, freezes: 0 }).reason).toBe(
			"1 more spark to buy one."
		);
	});
});

describe("opensWidgetSetup", () => {
	const within = {
		...badge(view.categories[0]?.badges[0]?.id ?? ""),
		id: "widget-placed",
	};

	it("a locked Within reach opens the Widget page", () => {
		expect(opensWidgetSetup({ ...within, earnedAt: undefined })).toBe(true);
	});

	it("not once it's earned, and never another badge", () => {
		expect(opensWidgetSetup({ ...within, earnedAt: 1 })).toBe(false);
		expect(
			opensWidgetSetup({ ...within, earnedAt: undefined, id: "widget-opened" })
		).toBe(false);
		expect(opensWidgetSetup(undefined)).toBe(false);
	});
});
