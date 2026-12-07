import { describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import { buildPathsPrompt, parsePathsResponse } from "./prompt";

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

	it("drops a duplicate actionType", () => {
		const { twigs, dropped } = parsePathsResponse(
			JSON.stringify([entry("breathing", 1), entry("breathing", 2)]),
			CATALOG
		);
		expect(twigs).toHaveLength(1);
		expect(dropped[0].reason).toBe("duplicate_action_type");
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

	it("returns everything dropped when the payload is not an array", () => {
		const { twigs, dropped } = parsePathsResponse("not json at all", CATALOG);
		expect(twigs).toEqual([]);
		expect(dropped).toEqual([{ actionType: null, reason: "unparseable" }]);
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

	it("proceeds on a cold start with a null profile", () => {
		const { user } = buildPathsPrompt(base);
		expect(user).toContain("stretched thin");
	});

	it("lists only the catalog it was given", () => {
		const { user } = buildPathsPrompt({
			...base,
			catalog: CATALOG.filter((c) => c.actionType !== "xolacer"),
		});
		expect(user).not.toContain("xolacer");
		expect(user).toContain("breathing");
	});
});
