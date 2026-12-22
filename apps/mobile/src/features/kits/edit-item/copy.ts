/** Every string on putting a kit's item in their own words (#1243). */
export const EDIT_ITEM = {
	cancel: "Cancel",
	closed: "This item isn't in your kit anymore",
	failed: "Couldn't save that. Try again.",
	line: "Only your copy changes. If the maker updates the kit, your words stay.",
	loading: "Loading the item",
	neverLearn:
		"That's on your Never learn list. Clear it there and I can keep it.",
	refused: "I can't keep that. Leave out numbers and addresses.",
	save: "Save",
	saved: "Saved",
	saving: "Saving…",
	steps: {
		example: "Sit back\nBreathe in for four",
		hint: "One to a line.",
		label: "Steps",
		tooLong: "One of the steps is too long.",
		tooMany: (max: number) => `Keep it to ${max} steps.`,
	},
	title: "Edit item",
} as const;
