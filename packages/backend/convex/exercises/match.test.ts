import { describe, expect, it } from "vitest";
import {
	type ExerciseTitle,
	isAtRisk,
	type MatchInput,
	matchExercise,
} from "./match";

const FIRST_SIX: ExerciseTitle[] = [
	"let_it_land",
	"find_your_edges",
	"make_room",
	"speak_to_it",
	"soften_toward_it",
	"reset",
];
const MODERATE: ExerciseTitle[] = [
	"pause_before_acting",
	"slow_it_down",
	"not_only_you",
	"name_the_room",
];

const GROUNDING: ExerciseTitle[] = [
	"reset",
	"find_your_edges",
	"slow_it_down",
	"name_the_room",
];
/** One session for each ladder step, the catch-all included. */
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
	it("routes high intensity (>=8) to reset", () => {
		const [first] = matchExercise({ ...base, intensity: 8 });
		expect(first).toBe("reset");
	});

	it("reads free-text granular labels through the emotion aliases (#536)", () => {
		expect(
			matchExercise({
				...base,
				granularLabel: "worried",
				intensity: 4,
				primaryEmotion: "confusion",
			})[0]
		).toBe("reset");
		// The original word still counts, not just the root it maps to.
		expect(
			matchExercise({
				...base,
				granularLabel: "despair",
				primaryEmotion: "confusion",
			})[0]
		).toBe("make_room");
	});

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

		it("orders the rest as the feeling would have", () => {
			const flagged = (input: Partial<MatchInput>) =>
				matchExercise({ ...base, ...input, atRisk: true });
			expect(flagged({ primaryEmotion: "numbness" })).toEqual([
				"reset",
				"find_your_edges",
				"name_the_room",
				"slow_it_down",
			]);
			expect(flagged({ primaryEmotion: "anxiety" })).toEqual([
				"reset",
				"slow_it_down",
				"find_your_edges",
				"name_the_room",
			]);
		});

		it("keeps today's matching just below the line", () => {
			const ranked = matchExercise({
				...base,
				intensity: 7,
				primaryEmotion: "shame",
			});
			expect(ranked[0]).toBe("soften_toward_it");
			expect(ranked).toHaveLength(FIRST_SIX.length + MODERATE.length);
		});
	});

	describe("isAtRisk", () => {
		it("reads the risk flag, an escalation, or an elevated or crisis level", () => {
			expect(isAtRisk({ riskFlag: true })).toBe(true);
			expect(isAtRisk({ escalated: true })).toBe(true);
			expect(isAtRisk({ safeguardLevel: "elevated" })).toBe(true);
			expect(isAtRisk({ safeguardLevel: "crisis" })).toBe(true);
			expect(isAtRisk({ riskFlag: false, safeguardLevel: "gentle" })).toBe(
				false
			);
			expect(isAtRisk({})).toBe(false);
		});
	});

	describe("catch-all ranks on meaning (#569)", () => {
		it("never lets meaning reorder a safety or emotion step", () => {
			const close = { make_room: 0.8, speak_to_it: 0.9 };
			expect(matchExercise({ ...base, intensity: 9 }, close)).toEqual(
				matchExercise({ ...base, intensity: 9 })
			);
			expect(
				matchExercise({ ...base, confirmationState: "gave_up" }, close)[0]
			).toBe("reset");
			expect(
				matchExercise({ ...base, primaryEmotion: "numbness" }, close)[0]
			).toBe("find_your_edges");
			expect(
				matchExercise({ ...base, primaryEmotion: "shame" }, close)[0]
			).toBe("soften_toward_it");
		});
	});
});
