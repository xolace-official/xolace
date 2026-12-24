import { describe, expect, it } from "vitest";
import {
	retainedSuggestion,
	type SuggestionInput,
	suggestedSpecialty,
} from "./xolacerSuggestion";

const base: SuggestionInput = {
	entryType: "open_prompt",
	intensity: 7,
	primaryEmotion: "sadness",
	safeguardLevel: "none",
	thematicTags: [],
};

describe("suggestedSpecialty", () => {
	it("suppresses a capitalised trauma tag", () => {
		expect(
			suggestedSpecialty({ ...base, thematicTags: ["family", "Trauma"] })
		).toBeNull();
	});

	it("suppresses trauma even when another theme would match", () => {
		expect(
			suggestedSpecialty({ ...base, thematicTags: ["family", "trauma"] })
		).toBeNull();
	});

	it("suppresses trauma over a matching emotion fallback", () => {
		expect(
			suggestedSpecialty({
				...base,
				primaryEmotion: "anxiety",
				thematicTags: ["trauma"],
			})
		).toBeNull();
	});

	it("excludes safeguard elevated", () => {
		expect(
			suggestedSpecialty({
				...base,
				safeguardLevel: "elevated",
				thematicTags: ["work"],
			})
		).toBeNull();
	});

	it("excludes safeguard crisis", () => {
		expect(
			suggestedSpecialty({
				...base,
				safeguardLevel: "crisis",
				thematicTags: ["work"],
			})
		).toBeNull();
	});
});

describe("retainedSuggestion", () => {
	for (const level of ["crisis", "elevated"] as const) {
		it(`clears a stale suggestion on ${level}`, () => {
			expect(retainedSuggestion(undefined, "burnout", level)).toBeUndefined();
		});
	}
});
