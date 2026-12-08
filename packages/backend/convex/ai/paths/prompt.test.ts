import { describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import { buildPathsPrompt, parsePathsResponse } from "./prompt";
import { TRY_THIS } from "./tryThis";

const WHY =
	"You said the mornings are the hardest, so this is one slow minute before the day starts.";

const entry = (actionType: string, order: number, why = WHY) => ({
	actionType,
	order,
	why,
});

describe("parsePathsResponse", () => {
	it("keeps valid twigs and renumbers order from 1", () => {
		const { twigs, dropped } = parsePathsResponse(
			JSON.stringify([
				entry("breathing", 2),
				entry("music_topic_calm_peace", 1),
			]),
			CATALOG
		);
		expect(dropped).toEqual([]);
		expect(twigs.map((t) => [t.actionType, t.order])).toEqual([
			["music_topic_calm_peace", 1],
			["breathing", 2],
		]);
	});

	it("tolerates code fences and prose around the array", () => {
		const raw =
			"Here you go:\n```json\n" +
			JSON.stringify([entry("breathing", 1), entry("audio_topic_grief", 2)]) +
			"\n```";
		expect(parsePathsResponse(raw, CATALOG).twigs).toHaveLength(2);
	});

	it("drops an unknown actionType with a reason", () => {
		const { twigs, dropped } = parsePathsResponse(
			JSON.stringify([entry("breathing", 1), entry("audio_topic_nope", 2)]),
			CATALOG
		);
		expect(twigs).toHaveLength(1);
		expect(dropped).toEqual([
			{ actionType: "audio_topic_nope", reason: "unknown_action_type" },
		]);
	});

	it("keeps one try-this twig and drops a second (#567)", () => {
		const { twigs, dropped } = parsePathsResponse(
			JSON.stringify([
				entry("try_brisk_walk", 1),
				entry("breathing", 2),
				entry("try_screens_off_hour", 3),
			]),
			CATALOG
		);
		expect(twigs.map((t) => t.actionType)).toEqual([
			"try_brisk_walk",
			"breathing",
		]);
		expect(dropped).toEqual([
			{ actionType: "try_screens_off_hour", reason: "second_try_this" },
		]);
	});

	// Prod no-ship 2026-09-19: a 25-word bridge why was dropped against a
	// 24-word cap, leaving 1 twig < MIN_TWIGS. The validator needs slack past
	// the prompt's "roughly 12–22".
	it("keeps a why that overshoots the prompt's rough range by a few words", () => {
		const why =
			"You said the people are slipping away for a dream you are not sure about, so this is a message to someone who still knows you well.";
		expect(why.split(/\s+/).length).toBe(27);
		const { dropped } = parsePathsResponse(
			JSON.stringify([entry("bridge", 1, why)]),
			CATALOG
		);
		expect(dropped).toEqual([]);
	});

	it("keeps at most four twigs", () => {
		const { twigs, dropped } = parsePathsResponse(
			JSON.stringify([
				entry("breathing", 1),
				entry("music_topic_calm_peace", 2),
				entry("audio_topic_grief", 3),
				entry("audio_topic_anxiety_relief", 4),
				entry("xolacer", 5),
			]),
			CATALOG
		);
		expect(twigs).toHaveLength(4);
		expect(dropped[0].reason).toBe("over_max");
	});
});

describe("buildPathsPrompt", () => {
	const base = {
		catalog: CATALOG,
		profile: null,
		tier: "plus" as const,
		understanding: {
			granularLabel: "heavy",
			intensity: 6,
			primaryEmotion: "sadness",
			safeguardLevel: "none",
			specificity: 7,
			supportNeed: "light" as const,
			temporalContext: "present_focused",
			thematicTags: ["work"],
			userLanguageTags: ["stretched thin"],
		},
	};

	it("offers every try-this entry with its curated step (#571)", () => {
		const { user } = buildPathsPrompt(base);
		for (const t of TRY_THIS) {
			expect(user).toContain(`- ${t.actionType}: ${t.modelDescription}`);
		}
	});

	// #521: context only for compounding domains tonight touched — the gate is
	// upstream; here, one line when given, none when not.
	it("adds one compounding line, roughly dated, only when given", () => {
		expect(buildPathsPrompt(base).user).not.toContain("weighing on them");
		const { user } = buildPathsPrompt({
			...base,
			compounding: [
				{ days: 20, domain: "work", returning: false, state: "easing" },
				{ days: 3, domain: "health", returning: true, state: "compounding" },
			],
		});
		const lines = user
			.split("\n")
			.filter((l) => l.includes("weighing on them"));
		expect(lines).toEqual([
			"- weighing on them lately: work for about 3 weeks, easing; health for a few days, returning",
		]);
	});
});

describe("the why line never carries compounding (#521)", () => {
	it.each([
		"You said work has been heavier than your usual, so this is one slow minute before the day.",
		"You said work keeps compounding lately, so this is one slow minute before the day starts.",
		"You said work has weighed on you for three weeks, so this is one slow minute before the day.",
		"You said work has been heavy for 20 days, so this is one slow minute before the day starts.",
	])("drops %s", (why) => {
		const { dropped } = parsePathsResponse(
			JSON.stringify([entry("breathing", 1, why)]),
			CATALOG
		);
		expect(dropped[0].reason).toBe("why_vocabulary");
	});
});

describe("past outcomes stay out of the why line (#565)", () => {
	it.each([
		"You tended this breathing 3 of 3 times, so here is one slow minute before the day starts.",
		"You went for this twice when work weighed on you, so here is one slow minute again.",
		"Like last time you said the mornings are hardest, so here is one slow minute to start.",
		"You said the mornings are the hardest, and this is your usual slow minute before the day.",
	])("drops %j", (why) => {
		const { dropped } = parsePathsResponse(
			JSON.stringify([entry("breathing", 1, why)]),
			CATALOG
		);
		expect(dropped[0]?.reason).toBe("why_vocabulary");
	});

	it("still ships a why with a non-count number", () => {
		const why =
			"You said the mornings are the hardest, so this is a 2-minute breath before the day starts.";
		expect(
			parsePathsResponse(JSON.stringify([entry("breathing", 1, why)]), CATALOG)
				.dropped
		).toEqual([]);
	});

	it("renders no history block when there is no history", () => {
		const ctx = {
			catalog: CATALOG,
			profile: null,
			tier: "plus" as const,
			understanding: {
				intensity: 5,
				primaryEmotion: "sadness",
				specificity: 5,
				supportNeed: "light" as const,
				thematicTags: [],
				userLanguageTags: [],
			},
		};
		expect(buildPathsPrompt({ ...ctx, history: [] })).toEqual(
			buildPathsPrompt(ctx)
		);
	});
});
