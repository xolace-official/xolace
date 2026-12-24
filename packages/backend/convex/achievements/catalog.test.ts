import { describe, expect, it } from "vitest";
import { FIXED_ACHIEVEMENTS } from "./catalog";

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
			["exploring", "first-kit", 10],
			["exploring", "first-kit-made", 10],
			["exploring", "widget-opened", 10],
			["exploring", "widget-placed", 10],
			["understanding", "understanding-1", 50],
			["understanding", "understanding-3", 50],
			["understanding", "understanding-8", 50],
		]);
	});
});
