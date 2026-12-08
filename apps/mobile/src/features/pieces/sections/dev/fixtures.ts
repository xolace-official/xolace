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

/** Draft again's "Write new lyrics": the same parts, new lines for the sung ones. */
export const PLAN_NEW_LINES: PlanSections = {
	sections: PLAN_SUNG.sections.map((part) =>
		part.lines
			? {
					...part,
					lines:
						part.name === "Verse"
							? "Coffee going cold beside me\nI let the quiet stay"
							: "Nothing here needs fixing\nI can meet it as it comes",
				}
			: part
	),
	styles: PLAN_SUNG.styles,
};

/** The same parts as an instrumental: no lines. */
export const PLAN_INSTRUMENTAL: PlanSections = {
	sections: PLAN_SUNG.sections.map(({ lines: _, ...part }) => part),
	styles: PLAN_SUNG.styles,
};

/**
 * As many parts as a plan takes (#1040): the keyboard over the lower
 * cards. The whole piece and the first part are full of styles, so neither
 * offers another; the last part has none.
 */
export const PLAN_LONG: PlanSections = {
	sections: [
		{
			name: "Intro",
			styles: ["soft pads", "rain", "slow swell", "no drums", "wide"],
			weight: 1,
		},
		...["Verse", "Chorus", "Verse 2", "Chorus 2", "Bridge", "Last chorus"].map(
			(name) => ({
				lines: "Morning finds the window first\nLight comes in before I do",
				name,
				styles: ["intimate vocals"],
				weight: 2,
			})
		),
		{ name: "Outro", styles: [], weight: 1 },
	],
	styles: [...PLAN_SUNG.styles, "fingerpicked", "close-miked", "tape hiss"],
};

export const SUNG_DESCRIPTION = "Warm acoustic guitar, gentle and hopeful";
