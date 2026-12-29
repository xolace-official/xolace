import type { IconName } from "@/components/shared/icon";

export const NOTIFY_COPY = {
	alert: {
		body: "Your device is blocking notifications, so this can’t be turned on from here. You can allow them in device settings.",
		ok: "Open Settings",
		title: "Notifications are off for Xolace",
	},
	banner: {
		body: "Your phone is blocking them, so nothing on this screen can reach you yet.",
		cta: "Open Settings",
		title: "Notifications are off for Xolace",
	},
	chatNote:
		"When someone asks to talk, answers your request, or writes while you’re away. Never what was written.",
	/** Where a notification can show the message (`previews/offered.ts`). */
	chatNotePreviews:
		"When someone asks to talk, answers your request, or writes while you’re away, and when Xolace announces something. You choose how much they show.",
	/** Chat v1's: it also says when Xolace announces something. */
	chatNoteV1:
		"When someone asks to talk, answers your request, or writes while you’re away, and when Xolace announces something. Never what people write to you.",
	chatPreviews: "Message previews",
	chatPreviewsNote:
		"App lock doesn’t cover notifications. What you pick here can be seen without unlocking Xolace.",
	chatRow: "Chat notifications",
	checkIns: "Check-ins",
	conversations: "Conversations",
	dailyQuote: "Daily quote",
	dailyQuoteNote:
		"Today’s quote, once a day at the time you choose. If it was made from your reflections, the notification says only that it’s here.",
	dailyQuotePaused:
		"Paused after a few went unopened. Turn it back on whenever you like.",
	dailyQuoteRow: "Daily quote",
	dailyQuoteSlots: {
		afternoon: "Afternoon",
		evening: "Evening",
		morning: "Morning",
	},
	dayLabels: ["noon", "6 pm", "midnight", "6 am", "noon"],
	gifts: "Gifts",
	giftsNote:
		"One line when someone claims a gift you gave: “Your gift was claimed 💛”. Never who. During quiet hours it waits until they end.",
	giftsRow: "Gifts",
	letters: "Letters",
	lettersNote:
		"One line when a letter is placed with you: “Someone wrote you a letter.” Never what it says. During quiet hours it waits until they end.",
	lettersRow: "Letters",
	notAfter: "Not after",
	notBefore: "Not before",
	pieces: "Pieces",
	piecesNote:
		"One line when a piece you made is ready, with its title, or when one didn’t come through. Never its lyrics. It comes as soon as the piece does, quiet hours or not.",
	piecesRow: "Pieces",
	quiet: "Quiet hours",
	quietNote: (after: string, before: string) =>
		`No reminders between ${after} and ${before}. One that’s due waits until morning.`,
	quietOffNote: "Reminders can arrive at any hour.",
	reach: "How I reach out",
	reachRow: "Reach me on…",
	reminders: "Reminders",
	remindersNote:
		"Now and then, one short line from Xolace: when you haven’t been by in a while, around the time you usually come, or just something a friend might text.",
	remindersRow: "Gentle reminders",
	sample: {
		a11y: (line: string, held: boolean) =>
			`A sample reminder: ${line}${held ? " Held until morning by quiet hours." : ""}`,
		a11yOff: "No reminders",
		app: "Xolace",
		date: "Sunday 9 November",
		held: (before: string) => `Held until ${before} · quiet hours`,
		kicker: "A SAMPLE",
		nothing: "Nothing can reach you right now",
		now: "now",
		remindersOff: "Gentle reminders are off",
		time: "9:30",
	},
} as const;

export type ChatPreviews = "name_and_message" | "name_only" | "none";

export const CHAT_PREVIEWS: readonly {
	id: ChatPreviews;
	label: string;
	sub: string;
}[] = [
	{
		id: "name_and_message",
		label: "Name and message",
		sub: "Shows who wrote and what they said, also on your lock screen.",
	},
	{
		id: "name_only",
		label: "Name only",
		sub: "Shows who wrote, never what they said.",
	},
	{
		id: "none",
		label: "No name or message",
		sub: "Says only that something is waiting for you.",
	},
];

export type Reach = "warm" | "direct" | "quiet";

export const REACH: readonly {
	id: Reach;
	label: string;
	desc: string;
	line: string;
}[] = [
	{
		desc: "Gentle recognition, like a friend who notices without demanding.",
		id: "warm",
		label: "Warm",
		line: "Sunday evenings have asked a lot of you lately. There’s room tonight if you want it.",
	},
	{
		desc: "Honest and pattern-aware, gets to the point.",
		id: "direct",
		label: "Direct",
		line: "Sunday nights are usually when it piles up for you. Tonight might be one of them.",
	},
	{
		desc: "Minimal presence, often just a word or two.",
		id: "quiet",
		label: "Quiet",
		line: "Still here, if tonight’s heavy.",
	},
];

export const NOTIFY_ICONS = {
	blocked: { android: "notifications_off", ios: "bell.slash" },
	check: { android: "check", ios: "checkmark" },
	moon: { android: "bedtime", ios: "moon.fill" },
	pick: { android: "unfold_more", ios: "chevron.up.chevron.down" },
	reachMeOn: { android: "send", ios: "paperplane" },
	sun: { android: "light_mode", ios: "sun.max" },
	xmark: { android: "close", ios: "xmark" },
} as const satisfies Record<string, IconName>;
