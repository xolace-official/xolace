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

describe("launch catalog (#683, #687)", () => {
	it("holds every fixed launch achievement, with the badge-subject ids and sparks", () => {
		expect(
			FIXED_ACHIEVEMENTS.map((a) => [a.category, a.achievementId, a.sparks])
		).toEqual([
			["getting_started", "joined", 10],
			["getting_started", "first-session", 10],
			["showing_up", "showing-up-5", 25],
			["showing_up", "showing-up-10", 25],
			["showing_up", "showing-up-25", 25],
			["showing_up", "showing-up-50", 50],
			["showing_up", "showing-up-100", 50],
			["showing_up", "showing-up-250", 100],
			["showing_up", "showing-up-500", 100],
			["showing_up", "showing-up-1000", 100],
			["exploring", "first-talk", 10],
			["exploring", "first-read", 10],
			["exploring", "read-5", 25],
			["exploring", "read-10", 25],
			["exploring", "read-25", 50],
			["exploring", "read-50", 50],
			["exploring", "first-quote", 10],
			["exploring", "sat-with-it", 10],
			["exploring", "first-exercise", 10],
			["exploring", "first-kindling", 10],
			["exploring", "asked-for-chat", 10],
			["exploring", "first-xolacer-chat", 10],
			["exploring", "shared-reflection", 10],
			["exploring", "first-listen", 10],
			["exploring", "first-letter", 10],
			["exploring", "widget-opened", 10],
			["exploring", "widget-placed", 10],
			["understanding", "understanding-1", 50],
			["understanding", "understanding-3", 50],
			["understanding", "understanding-8", 50],
		]);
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
