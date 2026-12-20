import type { Id } from "@xolace/backend/dataModel";
import type { KitPageKit } from "@/components/support-kit/support-kit-model";

/** A team kit with every field an item can carry, as the page read returns it. */
export const TEAM_KIT: KitPageKit = {
	coverKey: "dawn",
	forWhen: "The night before an exam, when your head won't stop",
	id: "kit_exam_night" as Id<"kits">,
	items: [
		{
			contentKey: "reset",
			howToTell: "Your shoulders drop and the next page feels possible.",
			itemKey: "i1",
			kind: "exercise",
			name: "A two-minute reset",
			note: "I do this in the library toilets. Nobody knows.",
			steps: [
				"Sit back",
				"Breathe in for four",
				"Out for six",
				"Again, five times",
			],
			whenToUse: "When you've read the same line three times.",
		},
		{
			action: { kind: "timer", minutes: 10 },
			howToTell:
				"You stopped when it rang, and the break didn't eat the night.",
			itemKey: "i2",
			kind: "plain",
			name: "Ten minutes off, on a timer",
			steps: ["Set it", "Walk, stretch, drink water", "Back when it rings"],
			whenToUse: "Every hour or so, before you feel you need it.",
		},
		{
			howToTell: "It's out of your head and on the page.",
			itemKey: "i3",
			kind: "vent",
			name: "Dump the worry",
			steps: [],
			whenToUse: "When the what-ifs are louder than the notes.",
		},
		{
			action: { kind: "reach_out", slot: "A friend on your course" },
			howToTell: "You laughed once, or you know you're not the only one.",
			itemKey: "i4",
			kind: "plain",
			name: "Text someone who's in it too",
			steps: ["Say where you're at", "Ask where they're at"],
			whenToUse: "When it feels like everyone else has it sorted.",
		},
	],
	maker: { credit: { kind: "team" }, type: "team" },
	name: "Exam night, sorted",
	needs: [{ label: "Exams", slug: "exams" }],
	version: 1,
};

/** A Xolacer's kit, with an item of a kind this build doesn't know (it draws as plain). */
export const XOLACER_KIT: KitPageKit = {
	...TEAM_KIT,
	coverKey: "a-cover-from-the-future",
	forWhen: "Your first week, when everyone else seems to know someone",
	id: "kit_first_week" as Id<"kits">,
	items: [
		{
			howToTell: "You said hello to one new person.",
			itemKey: "f1",
			kind: "hologram",
			name: "Something from a newer app",
			steps: ["Do the thing"],
			whenToUse: "When you're new and it's loud.",
		},
		...TEAM_KIT.items.slice(0, 3),
	],
	maker: {
		credit: { campus: "KNUST", firstName: "Ama", kind: "person" },
		type: "xolacer",
	},
	name: "First week on campus",
	needs: [
		{ label: "New place", slug: "new_place" },
		{ label: "Loneliness", slug: "loneliness" },
	],
};
