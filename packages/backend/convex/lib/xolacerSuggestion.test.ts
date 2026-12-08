import { describe, expect, it } from "vitest";
import {
	conversationOrigin,
	isInSuggestionCooldown,
	MIN_RATINGS_TO_JUDGE,
	MIN_SUGGESTION_INTENSITY,
	meetsRatingFloor,
	rankSuggestionCandidates,
	retainedSuggestion,
	SUGGESTION_COOLDOWN_MS,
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
	it("lets theme win over a matching emotion", () => {
		expect(
			suggestedSpecialty({
				...base,
				primaryEmotion: "anxiety",
				thematicTags: ["family"],
			})
		).toBe("family");
	});

	// The taxonomies are keyed on model output, so a tag naming an Object
	// prototype member must miss. On a plain-object lookup these resolve to a
	// truthy inherited function that would be returned as a Specialty.
	it.each(["constructor"])("returns null for the prototype key %s", (key) => {
		expect(suggestedSpecialty({ ...base, thematicTags: [key] })).toBeNull();
		expect(
			suggestedSpecialty({ ...base, primaryEmotion: key, thematicTags: [] })
		).toBeNull();
		expect(
			suggestedSpecialty({
				...base,
				granularLabel: key,
				primaryEmotion: "boredom",
				thematicTags: [],
			})
		).toBeNull();
	});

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

	it("passes safeguard gentle", () => {
		expect(
			suggestedSpecialty({
				...base,
				safeguardLevel: "gentle",
				thematicTags: ["work"],
			})
		).toBe("burnout");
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

	it("excludes one below the intensity floor", () => {
		expect(
			suggestedSpecialty({
				...base,
				intensity: MIN_SUGGESTION_INTENSITY - 1,
				thematicTags: ["work"],
			})
		).toBeNull();
	});

	// A tapped word-cloud session is a tap rather than a sentence, so it never
	// routes someone, even when a theme did get tagged.
	it("returns null for word_cloud even when a theme did get tagged", () => {
		expect(
			suggestedSpecialty({
				...base,
				entryType: "word_cloud",
				thematicTags: ["work"],
			})
		).toBeNull();
	});

	// The other direction: a typed session keeps the emotion fallback the map
	// deliberately includes, even when the classifier tagged no life domain.
	it("still suggests for a typed session with no thematic tags", () => {
		expect(
			suggestedSpecialty({
				...base,
				primaryEmotion: "anxiety",
				thematicTags: [],
			})
		).toBe("anxiety");
	});
});

describe("meetsRatingFloor", () => {
	it("excludes an average below 3.0 at the threshold", () => {
		expect(
			meetsRatingFloor({ ratingCount: MIN_RATINGS_TO_JUDGE, ratingSum: 14 })
		).toBe(false);
	});

	it("passes an average of exactly 3.0", () => {
		expect(
			meetsRatingFloor({ ratingCount: MIN_RATINGS_TO_JUDGE, ratingSum: 15 })
		).toBe(true);
	});

	// Both counters are optional on the profile and are maintained separately by
	// rateConversation, so a row can carry a count with no sum. That reads as an
	// average of 0 and must exclude — the app is vouching for this person.
	it("excludes a rated xolacer whose sum is missing", () => {
		expect(meetsRatingFloor({ ratingCount: MIN_RATINGS_TO_JUDGE })).toBe(false);
	});
});

describe("rankSuggestionCandidates", () => {
	const load = (
		xolacerProfileId: string,
		openCount: number,
		present = false
	) => ({
		openCount,
		present,
		xolacerProfileId,
	});

	it("orders by fewest open conversations when presence ties", () => {
		const ranked = rankSuggestionCandidates(
			[load("a", 3), load("b", 0), load("c", 1)],
			"session1"
		);
		expect(ranked.map((c) => c.xolacerProfileId)).toEqual(["b", "c", "a"]);
	});

	// Presence is the sort's first key: a present candidate outranks an absent
	// one even carrying more open conversations — reaching someone now is the
	// point of the feature, and MAX_OPEN_CONVERSATIONS is what still caps them.
	it("ranks a present candidate with more open conversations above an idle absent one", () => {
		const ranked = rankSuggestionCandidates(
			[load("absent", 0, false), load("present", 3, true)],
			"session1"
		);
		expect(ranked.map((c) => c.xolacerProfileId)).toEqual([
			"present",
			"absent",
		]);
	});
});

describe("isInSuggestionCooldown", () => {
	const now = 1_000_000_000_000;

	it("is closed just inside the window", () => {
		const row = {
			createdAt: now - SUGGESTION_COOLDOWN_MS + 1,
			suggestedSpecialty: "burnout",
		};
		expect(isInSuggestionCooldown([row], now)).toBe(true);
	});

	it("is open exactly at the window edge", () => {
		const row = {
			createdAt: now - SUGGESTION_COOLDOWN_MS,
			suggestedSpecialty: "burnout",
		};
		expect(isInSuggestionCooldown([row], now)).toBe(false);
	});

	// The real shape of the argument: a week of sessions, most carrying no
	// suggestion, the one that does sitting somewhere in the middle. Every other
	// case here passes a single row, which never exercises the walk.
	it("finds a suggestion that is not the first row", () => {
		const history = [
			{ createdAt: now - 6000 },
			{ createdAt: now - 5000 },
			{ createdAt: now - 4000, suggestedSpecialty: "family" },
			{ createdAt: now - 3000 },
		];
		expect(isInSuggestionCooldown(history, now)).toBe(true);
	});

	it("is open when every suggestion in the history has aged out", () => {
		const history = [
			{
				createdAt: now - SUGGESTION_COOLDOWN_MS - 1,
				suggestedSpecialty: "grief",
			},
			{ createdAt: now - 2000 },
			{ createdAt: now - 1000 },
		];
		expect(isInSuggestionCooldown(history, now)).toBe(false);
	});
});

describe("conversationOrigin", () => {
	it("stamps a suggestion when a recent specialty overlaps what they declare", () => {
		expect(conversationOrigin(["burnout"], ["burnout", "anxiety"])).toBe(
			"suggestion"
		);
	});

	it("stamps direct with no overlap", () => {
		expect(conversationOrigin(["burnout"], ["grief", "family"])).toBe("direct");
	});
});

describe("retainedSuggestion", () => {
	it("takes a newly resolved suggestion over the stored one", () => {
		expect(retainedSuggestion("grief", "burnout", "none")).toBe("grief");
	});

	// The stored field is the cooldown record, so this is the case that used to
	// reopen the 7-day window: a re-classify whose resolve declined because the
	// user had, in the meantime, acted on the suggestion.
	it("survives a gentle re-classify", () => {
		expect(retainedSuggestion(undefined, "family", "gentle")).toBe("family");
	});

	for (const level of ["crisis", "elevated"] as const) {
		it(`clears a stale suggestion on ${level}`, () => {
			expect(retainedSuggestion(undefined, "burnout", level)).toBeUndefined();
		});
	}

	it("treats a missing safeguard level as safe", () => {
		expect(retainedSuggestion(undefined, "burnout", undefined)).toBe("burnout");
	});
});
