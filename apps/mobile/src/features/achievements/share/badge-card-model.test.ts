import { describe, expect, it } from "vitest";
import {
	badgeCard,
	canShareBadge,
} from "@/features/achievements/share/badge-card-model";

const EARNED_AT = Date.UTC(2026, 10, 4, 12);
const badge = {
	achievementId: "streak-10",
	art: { fallback: false, thumbhash: null, url: "https://cdn.test/s10.png" },
	copy: "Ten days. You keep coming back.",
	earnedAt: EARNED_AT,
	title: "10 days by the fire",
};
const locale = "en-GB";

describe("canShareBadge", () => {
	it("shares an unlocked badge, never a locked one", () => {
		expect(canShareBadge({ earnedAt: EARNED_AT })).toBe(true);
		expect(canShareBadge({})).toBe(false);
	});
});

describe("badgeCard", () => {
	it("leaves the name off unless it is asked for", () => {
		const off = badgeCard(badge, {
			displayName: "Quiet Fern",
			includeName: false,
			locale,
		});
		expect(off?.name).toBeNull();
		expect(off?.label).not.toContain("Quiet Fern");
		const on = badgeCard(badge, {
			displayName: "  Quiet Fern ",
			includeName: true,
			locale,
		});
		expect(on?.name).toBe("Quiet Fern");
		expect(on?.label).toContain("Quiet Fern");
	});

	it("draws no name when there is none to draw, even when asked", () => {
		expect(
			badgeCard(badge, { displayName: "   ", includeName: true, locale })?.name
		).toBeNull();
	});

	it("makes no card for a locked or missing badge", () => {
		expect(
			badgeCard({ ...badge, earnedAt: undefined }, { includeName: false })
		).toBeNull();
		expect(badgeCard(null, { includeName: false })).toBeNull();
		expect(badgeCard(undefined, { includeName: false })).toBeNull();
	});
});
