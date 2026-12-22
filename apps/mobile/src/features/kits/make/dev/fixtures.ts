import type { KitNeed } from "@/components/support-kit/support-kit-model";
import type { KitDraft } from "../make-model";

export const NEEDS: KitNeed[] = [
	{ label: "Exams", slug: "exams" },
	{ label: "Can't sleep", slug: "cant-sleep" },
	{ label: "Sunday dread", slug: "sunday-dread" },
	{ label: "A breakup", slug: "breakup" },
];

/** A draft from four tools: one names a person, one a condition, one left out. */
export const DRAFT: KitDraft = {
	draft: {
		coverKey: "ember",
		forWhen: "The night before an exam, when your head won't stop",
		items: [
			{
				draftedBy: "maker",
				howToTell: "My shoulders drop by the time I'm back",
				key: "walk",
				kind: "plain",
				name: "Walk the long way round",
				picked: true,
				steps: ["Shoes on, phone in pocket", "Round the block twice, slowly"],
				whenToUse: "When my chest goes tight before an exam",
			},
			{
				draftedBy: "maker",
				howToTell: "I've laughed at least once",
				key: "call",
				kind: "plain",
				name: "Call Kofi",
				picked: true,
				steps: [],
				suggestion: {
					action: { kind: "reach_out", slot: "someone who makes you laugh" },
					flags: ["names_person"],
					name: "Call someone who makes you laugh",
					says: ["Kofi"],
				},
				whenToUse: "When I'm stuck in my own head",
			},
			{
				draftedBy: "maker",
				howToTell: "",
				key: "breaths",
				kind: "plain",
				name: "Three slow breaths",
				picked: true,
				steps: [],
				suggestion: {
					flags: ["names_condition"],
					says: ["my anxiety disorder"],
					whenToUse: "When your thoughts start racing",
				},
				whenToUse: "When my anxiety disorder flares up",
			},
			{
				draftedBy: "maker",
				howToTell: "",
				key: "tea",
				kind: "plain",
				name: "Make tea",
				picked: false,
				steps: [],
				whenToUse: "When I can't start",
			},
		],
		name: "Exam night, sorted",
		needs: ["exams"],
	},
	ok: true,
	wordsChecked: true,
};

/** The same draft, its flags come without any wording from Xolace. */
export const DRAFT_FLAGS_ONLY: KitDraft = {
	...DRAFT,
	draft: {
		...DRAFT.draft,
		items: DRAFT.draft.items.map((item) =>
			item.suggestion
				? {
						...item,
						suggestion: {
							flags: item.suggestion.flags,
							says: item.suggestion.says,
						},
					}
				: item
		),
	},
};
