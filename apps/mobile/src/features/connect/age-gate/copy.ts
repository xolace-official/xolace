import type { Href } from "expo-router";
import type { IconName } from "@/components/shared/icon";

interface Outcome {
	body: string;
	title: string;
}
interface Way {
	href: Href;
	icon: IconName;
	id: "kindling" | "library" | "crisis";
	sub: string;
	title: string;
}

export const AGE = {
	ask: {
		cont: "Continue",
		decline: "Prefer not to say",
		lead: {
			kit_submission: "Putting a kit on the shelf is for people 18 and over.",
			letters: "It decides who you can be matched with.",
			xolacer_chat: "Talking with a Xolacer is for people 18 and over.",
		},
		picker: "Date of birth",
		private: {
			kit_submission: "Kept private. It never shows on your kit.",
			letters: "Kept private. No one you write to or hear from sees it.",
			xolacer_chat: "Kept private. Xolacers never see it.",
		},
		saving: "Saving…",
		title: "When were you born?",
	},
	failed: "Couldn’t save that date. Try again.",
	ok: "OK",
	outcomes: {
		kit_submission: {
			declined: {
				body: "Without a date of birth your kit can't go on the shelf. You can add it next time you put one up.",
				title: "No problem",
			},
			not_available: {
				body: "Putting a kit on the shelf is for people 18 and over. You can keep making and using your own.",
				title: "The shelf isn't open to you yet",
			},
			under_13: {
				body: "So we can't put your kit on the shelf. If things feel heavy right now, someone at a crisis line can help.",
				title: "Xolace is for people 13 and over",
			},
		},
		letters: {
			declined: {
				body: "Without a date of birth, letters stay closed. You can add it next time you write or say yes to receiving them.",
				title: "No problem",
			},
			not_available: {
				body: "Letters are for people 18 and over. There’s still plenty here for you.",
				title: "Letters aren’t open to you yet",
			},
			under_13: {
				body: "So we can’t open letters for you. If things feel heavy right now, someone at a crisis line can help.",
				title: "Xolace is for people 13 and over",
			},
		},
		xolacer_chat: {
			declined: {
				body: "Without a date of birth, you can't start a chat with a Xolacer or pick one back up. You can add it next time you try.",
				title: "No problem",
			},
			not_available: {
				body: "Talking with a Xolacer is for people 18 and over. There’s still plenty here for you.",
				title: "Xolacer chats aren’t open to you yet",
			},
			under_13: {
				body: "So we can’t open Xolacer chats for you. If things feel heavy right now, someone at a crisis line can help.",
				title: "Xolace is for people 13 and over",
			},
		},
	} satisfies Record<string, Record<string, Outcome>>,
	ways: [
		{
			href: "/kindling",
			icon: { android: "local_fire_department", ios: "leaf" },
			id: "kindling",
			sub: "A few small things to try, picked for you",
			title: "Kindling",
		},
		{
			href: "/explore/library",
			icon: { android: "menu_book", ios: "books.vertical" },
			id: "library",
			sub: "Stories and guides from people who’ve been there",
			title: "The Library",
		},
		{
			href: "/crisis-resources?from=xolacer_age_gate",
			icon: { android: "call", ios: "phone" },
			id: "crisis",
			sub: "Crisis lines, any time",
			title: "Need someone now?",
		},
	] as const satisfies readonly Way[],
} as const;
