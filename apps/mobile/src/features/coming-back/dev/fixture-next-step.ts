import type { Id } from "@xolace/backend/dataModel";
import type { NextStep } from "@/features/coming-back/use-next-step";

/** Their own tool, as the next step offers it after a not-good answer (#1108). */
export const FIXTURE_NEXT_STEP: NonNullable<NextStep> = {
	tool: {
		askedAbout: false,
		howToTell: "your shoulders drop and your breath slows",
		id: "fixture-tool" as Id<"memory_items">,
		name: "the box breathing",
		quote: "Counting to four in and out got me through the train",
		steps: [
			"Breathe in for four",
			"Hold for four",
			"Breathe out for four",
			"Hold for four, then go again",
		],
		whenToUse: "when your chest goes tight before a meeting",
	},
};

/** The same tool with no name kept (extracted before #1108): a generic title. */
export const FIXTURE_NEXT_STEP_UNNAMED: NonNullable<NextStep> = {
	tool: { ...FIXTURE_NEXT_STEP.tool, name: undefined, quote: undefined },
};

/** Their only tool is the one that just didn't help: Talk it through leads. */
export const FIXTURE_NEXT_STEP_TALK: NonNullable<NextStep> = {};

/** Didn't get to it: the tool it asked about, offered again. */
export const FIXTURE_NEXT_STEP_AGAIN: NonNullable<NextStep> = {
	tool: {
		askedAbout: true,
		howToTell: "your head feels clearer",
		id: "fixture-walk" as Id<"memory_items">,
		name: "your walk round the block",
		quote: "Going round the block clears my head",
		steps: ["Put your shoes on", "Walk to the corner and back"],
		whenToUse: "when work piles up",
	},
};
