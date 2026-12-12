import { describe, expect, it } from "vitest";
import {
	calibratedScore,
	type EpisodeTraits,
	isWeak,
	keywordScores,
	keywordTerms,
	pickVaried,
} from "./recallRank";

describe("keywordTerms", () => {
	it("keeps what the line is about and drops the filler", () => {
		expect(
			keywordTerms("I went to the dentist with Mum and it was ok")
		).toEqual(["went", "dentist", "mum"]);
	});

	it("keeps names before other words past sixteen terms", () => {
		const long =
			"Meetings, emails, reports, printers, lunches, deadlines, invoices, budgets, slides, reviews, calls, forecasts, spreadsheets, targets, audits, projects. Later Tobi rang.";
		const terms = keywordTerms(long);
		expect(terms).toHaveLength(16);
		expect(terms).toContain("tobi");
	});
});

describe("keywordScores", () => {
	it("scores the episode holding a rare word above one holding only a common one", () => {
		const [rare, common, none] = keywordScores(
			["dentist", "work"],
			[
				"the dentist after work",
				"work again",
				"a walk by the river",
				"work work",
				"more work",
			]
		);
		expect(rare).toBeGreaterThan(common ?? 0);
		expect(none).toBe(0);
	});
});

describe("calibratedScore", () => {
	it("is weak with nothing in common and not weak for a close match", () => {
		expect(isWeak(calibratedScore({ cosine: 0, keyword: 0 }))).toBe(true);
		expect(isWeak(calibratedScore({ cosine: 0.6, keyword: 0 }))).toBe(false);
	});
});

describe("pickVaried", () => {
	const day = (key: string, words: string[], days = 0): EpisodeTraits => ({
		createdAt: days * 24 * 60 * 60 * 1000,
		key,
		primaryEmotion: "fear",
		words,
	});

	it("keeps one of a group, in the place of its best-ranked member, the preferred one shown", () => {
		const kept = pickVaried(
			[
				day("a", ["exam", "stress", "sleep"]),
				day("b", ["walk", "river"]),
				day("c", ["exam", "stress", "sleep", "ade"]),
			],
			3,
			(x, y) => x.words.length > y.words.length
		);
		expect(kept.map((e) => e.key)).toEqual(["c", "b"]);
	});

	it("keeps days that only share a theme, and days months apart that only partly read alike", () => {
		const kept = pickVaried(
			[
				day("a", ["work", "manager", "launch"]),
				day("b", ["work", "train", "late"]),
				day("c", ["exam", "stress", "sleep"], 0),
				day("d", ["exam", "stress", "eat"], 90),
			],
			4,
			() => false
		);
		expect(kept.map((e) => e.key)).toEqual(["a", "b", "c", "d"]);
	});
});
