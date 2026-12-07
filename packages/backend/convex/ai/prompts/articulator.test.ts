import { describe, expect, it } from "vitest";
import { entryForAi } from "./accumulatedInput";
import { buildArticulatorPrompt } from "./articulator";

/** B10: the mirror reads the feeling words people pick, apart from their writing. */
const buildWith = ({
	entryType,
	rawInput,
	textures,
	writtenChars,
	wroteLater,
}: {
	entryType: string;
	rawInput: string;
	textures?: string[];
	writtenChars?: number;
	wroteLater?: boolean;
}) =>
	buildArticulatorPrompt({
		classification: {
			intensity: 5,
			primaryEmotion: "sadness",
			primaryEmotionConfidence: 0.6,
			requiresFollowUp: false,
			specificity: 3,
			supportNeed: "none",
			thematicTags: [],
			userLanguageTags: [],
		},
		entryType,
		intakeSignals: { disclosureStyle: "keep_it_brief" },
		isFirstSession: true,
		mirrorTone: "adaptive",
		patternSummary: "(none)",
		rawInput: entryForAi({ entryType, rawInput, textures }),
		recentMirrors: [],
		safeguardLevel: "none",
		textures,
		writtenChars,
		wroteLater,
	});

describe("articulator — picked feeling words (B10)", () => {
	it("typed only: no feeling-words block, their text as the input", () => {
		const { system, user } = buildWith({
			entryType: "open_prompt",
			rawInput: "work again, all week",
		});
		expect(system).not.toContain("## Feeling Words");
		expect(user).toBe("work again, all week");
	});
});
