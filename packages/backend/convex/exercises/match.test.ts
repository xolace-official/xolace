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
	it("defaults to let_it_land for sadness at moderate intensity", () => {
		const [first] = matchExercise(base);
		expect(first).toBe("let_it_land");
	});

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

	it("routes gave_up state to reset first", () => {
		const [first] = matchExercise({ ...base, confirmationState: "gave_up" });
		expect(first).toBe("reset");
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
