import type { Id } from "@xolace/backend/dataModel";
import type { NextStep } from "@/features/coming-back/use-next-step";
import type { WhatHelped } from "@/features/coming-back/use-what-helped";

const BOX_BREATHING = {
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
};

/** Their own tool, as the next step offers it after a not-good answer (#1108). */
export const FIXTURE_NEXT_STEP: NonNullable<NextStep> = { tool: BOX_BREATHING };

/** A tool from a kit they added (#1250): the kit's words, and the kit it came from. */
export const FIXTURE_NEXT_STEP_KIT: NonNullable<NextStep> = {
	tool: {
		askedAbout: false,
		howToTell: "You can start the next page",
		id: "fixture-kit-tool" as Id<"memory_items">,
		kit: { name: "Exam night, sorted" },
		name: "Ten minutes away",
		steps: ["Walk round the block", "Leave your phone on the desk"],
		whenToUse: "When revision stops going in",
	},
};

/** The same tool with no name kept (extracted before #1108): a generic title. */
export const FIXTURE_NEXT_STEP_UNNAMED: NonNullable<NextStep> = {
	tool: { ...BOX_BREATHING, name: undefined, quote: undefined },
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

/** What helped? after a good answer (#1109): their two tools to pick. */
export const FIXTURE_WHAT_HELPED: NonNullable<WhatHelped> = {
	learns: true,
	told: false,
	tools: [
		{
			id: "fixture-walk" as Id<"memory_items">,
			name: "your walk round the block",
		},
		{ id: "fixture-tool" as Id<"memory_items">, name: "the box breathing" },
	],
};

/** One picked: "I'll remember that your walk round the block helped." */
export const FIXTURE_WHAT_HELPED_PICKED: NonNullable<WhatHelped> = {
	...FIXTURE_WHAT_HELPED,
	picked: FIXTURE_WHAT_HELPED.tools[0],
};

/** Their own words sent and a new tool kept from them, with its Undo. */
export const FIXTURE_WHAT_HELPED_KEPT: NonNullable<WhatHelped> = {
	...FIXTURE_WHAT_HELPED,
	kept: { name: "calling your sister" },
	told: true,
};

/** No tools of theirs yet: only their words, which memory reads. */
export const FIXTURE_WHAT_HELPED_WORDS: NonNullable<WhatHelped> = {
	learns: true,
	told: false,
	tools: [],
};
