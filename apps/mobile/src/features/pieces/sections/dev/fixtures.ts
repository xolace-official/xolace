import type { PlanSections } from "../../words-model";

/** A sung plan as Xolace drafts it (#1001): Intro and Outro carry no lines. */
export const PLAN_SUNG: PlanSections = {
	sections: [
		{ name: "Intro", styles: ["soft fingerpicked guitar"], weight: 1 },
		{
			lines: "Morning finds the window first\nLight comes in before I do",
			name: "Verse",
			styles: ["intimate vocals", "light percussion"],
			weight: 2,
		},
		{
			lines:
				"I don't have to have it figured\nJust to let the day come through",
			name: "Chorus",
			styles: ["fuller strumming", "warm harmonies"],
			weight: 2,
		},
		{ name: "Outro", styles: ["guitar fading out"], weight: 1 },
	],
	styles: ["warm acoustic folk", "gentle", "hopeful", "80 BPM", "G major"],
};

/** The same parts as an instrumental: no lines. */
export const PLAN_INSTRUMENTAL: PlanSections = {
	sections: PLAN_SUNG.sections.map(({ lines: _, ...part }) => part),
	styles: PLAN_SUNG.styles,
};

export const SUNG_DESCRIPTION = "Warm acoustic guitar, gentle and hopeful";
