import { describe, expect, it } from "vitest";
import { classificationResult } from "../../test/fixtures.helpers";
import { buildArticulatorPrompt } from "./articulator";

const MOMENTS = {
	"first mirror": {},
	"Not quite": { existingMirror: "It sat heavy.", userFeedback: "not_quite" },
	"Say more": { existingMirror: "It sat heavy.", userFeedback: "say_more" },
};

const promptOf = (
	safeguardLevel: "none" | "gentle" | "elevated" | "crisis",
	moment: keyof typeof MOMENTS
) =>
	buildArticulatorPrompt({
		claimStrength: "measured",
		classification: classificationResult(),
		isFirstSession: false,
		mirrorTone: "adaptive",
		patternSummary: "",
		rawInput: "heavy tonight",
		recentMirrors: [],
		safeguardLevel,
		...MOMENTS[moment],
	});

/** Whole prompts, so any change to what someone at risk is answered with shows in review. */
describe.each(["elevated", "crisis"] as const)("the prompt at %s", (level) => {
	it.each(Object.keys(MOMENTS) as (keyof typeof MOMENTS)[])("%s", (moment) => {
		expect(promptOf(level, moment)).toMatchSnapshot();
	});
});
