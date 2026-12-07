import { describe, expect, it } from "vitest";
import {
	BADGE_ART_KEYS,
	FIXED_ACHIEVEMENTS,
	findAchievement,
	isStreakRung,
} from "./catalog";

describe("streak rungs (#683)", () => {
	it("are dense early, every 10 to 100, every 20 to 200, then every 30", () => {
		const rungs = Array.from({ length: 300 }, (_, i) => i + 1).filter(
			isStreakRung
		);
		expect(rungs).toEqual([
			3, 5, 7, 10, 14, 21, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180,
			200, 230, 260, 290,
		]);
	});

	it("add a yearly rung that the every-30 rule never lands on", () => {
		expect(isStreakRung(350)).toBe(true);
		expect(isStreakRung(360)).toBe(false);
		expect(isStreakRung(365)).toBe(true);
		expect(isStreakRung(380)).toBe(true);
		expect(isStreakRung(730)).toBe(true);
		expect(isStreakRung(1095)).toBe(true);
	});

	it("is not an achievement off the ladder", () => {
		expect(findAchievement("streak-4")).toBeUndefined();
		expect(findAchievement("streak-0")).toBeUndefined();
		expect(findAchievement("streak-abc")).toBeUndefined();
		expect(findAchievement("streak-030")).toBeUndefined();
	});
});

describe("badge art keys (#687, #690)", () => {
	it("name every image an achievement can show, so the upload script has a finite list", () => {
		const shown = new Set(FIXED_ACHIEVEMENTS.map((a) => a.artKey));
		// Ten years of streak covers every stage, the bonfire and every star count.
		for (let days = 1; days <= 3650; days++) {
			const art = findAchievement(`streak-${days}`)?.artKey;
			if (art) {
				shown.add(art);
			}
		}
		expect(new Set(BADGE_ART_KEYS)).toEqual(shown);
	});
});
