import { describe, expect, it } from "vitest";
import {
	type ExerciseTitle,
	isAtRisk,
	type MatchInput,
	matchExercise,
} from "./match";

const GROUNDING: ExerciseTitle[] = [
	"reset",
	"find_your_edges",
	"slow_it_down",
	"name_the_room",
];
const FEELINGS: Partial<MatchInput>[] = [
	{ primaryEmotion: "sadness" },
	{ primaryEmotion: "anxiety" },
	{ primaryEmotion: "numbness" },
	{ primaryEmotion: "helplessness" },
	{ primaryEmotion: "shame" },
	{ primaryEmotion: "anger" },
	{ primaryEmotion: "loneliness" },
	{ primaryEmotion: "joy", userLanguageTags: ["left out"] },
];

const base: MatchInput = {
	confirmationState: "confirmed",
	entryType: "open_prompt",
	intensity: 5,
	primaryEmotion: "sadness",
	userLanguageTags: [],
};

describe("matchExercise", () => {
	describe("a flagged session gets only grounding", () => {
		const signals: [string, Partial<MatchInput>][] = [
			["the risk flag", { atRisk: isAtRisk({ riskFlag: true }) }],
			["an escalation", { atRisk: isAtRisk({ escalated: true }) }],
			[
				"an elevated level",
				{ atRisk: isAtRisk({ safeguardLevel: "elevated" }) },
			],
			["a crisis level", { atRisk: isAtRisk({ safeguardLevel: "crisis" }) }],
			["intensity 8", { intensity: 8 }],
			["intensity 10", { intensity: 10 }],
		];

		for (const [signal, flag] of signals) {
			it(`gives ${signal} the four, Three breaths first`, () => {
				for (const feeling of FEELINGS) {
					const ranked = matchExercise({ ...base, ...feeling, ...flag });
					expect(ranked[0], signal).toBe("reset");
					expect([...ranked].sort(), signal).toEqual([...GROUNDING].sort());
				}
			});
		}

		it("is never empty and never offers the other six, whatever the session", () => {
			const states: MatchInput["confirmationState"][] = [
				"confirmed",
				"refined",
				"gave_up",
				"abandoned",
			];
			const close = { let_it_land: 0.9, name_the_room: 0.8, speak_to_it: 0.95 };
			for (const feeling of FEELINGS) {
				for (const confirmationState of states) {
					for (const similarity of [undefined, close]) {
						const ranked = matchExercise(
							{ ...base, ...feeling, atRisk: true, confirmationState },
							similarity
						);
						expect(ranked.length).toBeGreaterThan(0);
						expect(ranked.every((t) => GROUNDING.includes(t))).toBe(true);
					}
				}
			}
		});
	});
});
