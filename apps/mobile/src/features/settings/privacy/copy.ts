import { Platform } from "react-native";
import type { IconName } from "@/components/shared/icon";
import { LOCK_TIMEOUT_IDS, type LockTimeout } from "@/lib/lock-timeouts";

export const PRIVACY_COPY = {
	a11y: (line: string, memory: boolean, share: boolean) =>
		[
			`What Xolace keeps. ${line}.`,
			memory
				? "Remembers what you write."
				: "New sessions kept without their words.",
			share
				? "Sharing is picked for you after a session."
				: "Nothing is shared unless you say yes.",
			"Your voice, and who you write to, are never kept.",
		].join(" "),
	alert: {
		body: (count: string) =>
			`${count} of your sessions are older than that. They’ll be deleted within a day and can’t be brought back.`,
		capped: (count: number) => `More than ${count}`,
		ok: "Delete them",
		title: (ago: string) => `Delete sessions older than ${ago}?`,
	},
	appLock: "This phone",
	appLockNote: (away: string) =>
		`Xolace asks for ${
			Platform.OS === "ios"
				? "Face ID, Touch ID or your phone’s passcode"
				: "your fingerprint, face or your phone’s PIN"
		} when it opens, and ${away}.`,
	appLockRow: "App lock",
	appLockTimeout: "Lock after",
	appLockUnavailable:
		"Set a passcode on your phone to use the app lock. Xolace uses your phone’s own lock.",
	chat: "Chat",
	chatNote:
		"On: the people you chat with see when you’ve read their messages, and you see when they’ve read yours. Off hides both.",
	chatRow: "Read receipts",
	copy: "Get a copy of my data",
	copyUrl: "mailto:privacy@xolaceinc.com?subject=A%20copy%20of%20my%20data",
	copyValue: "Email",
	delete: "Delete",
	deleteAccount: "Delete account",
	deleteData: "Delete all my data",
	deleteNote: "Both ask first, and say what goes and what stays.",
	footer: "Encrypted · never sold · never used to train AI",
	keep: "Keep my sessions",
	keepNote:
		"Older sessions are deleted by themselves within a day. Keeping longer starts from now; what’s gone doesn’t come back.",
	kicker: "What Xolace keeps",
	letters: "Letters",
	lettersNote:
		"Strangers write short, unsigned letters of encouragement. On: Xolace can place one with you, picked by how your recent sessions felt. The sender never learns who you are.",
	lettersRow: "Receive letters",
	memory: "Memory",
	memoryKitsNote:
		"Support kits you’ve added stay with it off; Xolace just stops learning from them.",
	memoryNote:
		"Xolace remembers what you’ve shared with it; that’s how it comes to know you. Turn this off and new sessions are kept without their words.",
	memoryOff: "From now on, sessions without their words",
	memoryOn: "What you write, so Xolace knows you",
	memoryRow: "Personal memory",
	never: "Never kept: your voice, or who you write to with Trusted Bridge",
	outside: (label: string) => `${label}, opens outside Xolace`,
	policy: "Privacy policy",
	remember: "What Xolace remembers",
	rememberWaiting: (n: number) => (n === 1 ? "1 to check" : `${n} to check`),
	shareNote:
		"After some sessions, Xolace offers to leave one short line for others who feel the same, with names and details taken out. On: “Yes” is picked for you, and you can still say not this time. A session in crisis is never shared.",
	shareOff: "Shared with no one unless you say yes",
	shareOn: "After a session, “Yes” to sharing is picked for you",
	shareRow: "Share by default",
	sharing: "Sharing",
	suggest: "Support kits",
	/** Unasked offers only (#1251): their kits open, and Talk finds them, either way. */
	suggestMemoryOff:
		"With memory off, no suggestions from kits. Your kits still open.",
	suggestNote:
		"Lets Xolace offer one thing to try from your kits, at most twice a week, and ask if it helped.",
	suggestRow: "Suggest from my kits",
	title: "Privacy & Data",
	yourData: "Your data",
} as const;

const TIMEOUT_WORDS: Record<LockTimeout, { away: string; label: string }> = {
	"1_hour": { away: "after an hour away", label: "1 hour" },
	"1_minute": { away: "after a minute away", label: "1 minute" },
	"5_minutes": { away: "after 5 minutes away", label: "5 minutes" },
	"15_minutes": { away: "after 15 minutes away", label: "15 minutes" },
	immediately: { away: "each time you come back to it", label: "Immediately" },
};

/** How long Xolace may stay in the background before the app lock comes back (#1138). */
export const APP_LOCK_TIMEOUTS = LOCK_TIMEOUT_IDS.map((id) => ({
	id,
	...TIMEOUT_WORDS[id],
}));

export type Retention = "indefinite" | "1_year" | "6_months";

export const RETENTION: readonly {
	id: Retention;
	label: string;
	sub: string;
	line: string;
	ago: string;
}[] = [
	{
		ago: "",
		id: "indefinite",
		label: "Until I delete them",
		line: "Your sessions, until you delete them",
		sub: "Nothing goes by itself",
	},
	{
		ago: "a year",
		id: "1_year",
		label: "1 year",
		line: "Your sessions, for a year",
		sub: "Sessions older than a year go",
	},
	{
		ago: "6 months",
		id: "6_months",
		label: "6 months",
		line: "Your sessions, for 6 months",
		sub: "Sessions older than 6 months go",
	},
];

export type SheetKind = "data" | "account";

export interface DeleteSheetCopy {
	confirm: string;
	done: string;
	goes: readonly string[];
	keep: string;
	lead: string;
	stays: readonly string[];
	title: string;
}

export const DELETE_COPY = {
	/** While Chat v1 is on (#1319): what stays of it, and `lead` in place of the data sheet's. */
	chat: {
		account:
			"Your chats, for the people you talked to, without your name or your messages. We hold what you sent for 30 days in case someone reports it, or longer if a report is open. Then it’s deleted.",
		data: "Your chats, because each one belongs to two people.",
		/** After `data`, unless they are banned from chat and can't open one. */
		dataOwn: "You can delete any message you sent, or delete your account.",
		lead: "Everything you’ve written outside chat goes, now and for good. Your account stays, so you can start again.",
	},
	confirmHint: "Can't be undone.",
	failed: { description: "Please try again.", title: "Something went wrong" },
	goes: "Goes",
	/** On both sheets while support kits are on (#1245). */
	kitRecord:
		"If Xolace reviewed a support kit of yours, the team’s record of it: its name, when it’s for, and each thing in it with its steps and when to use it. Your notes, contacts and links go.",
	/** On the data sheet while a support kit of theirs is with the team (#1245). */
	kitWaiting: {
		appeal: "The other look at your support kit. You can’t ask again",
		review: "The review of your support kit",
	},
	plusBilling: {
		android:
			"Xolace+ billing, which is Google Play’s: cancel it in Google Play",
		ios: "Xolace+ billing, which is Apple’s: cancel it in your Apple ID",
	},
	sheets: {
		account: {
			confirm: "Delete account",
			done: "Signed out. Your account goes within a few hours.",
			goes: [
				"Your account and sign-in",
				"Everything you’ve written",
				"Pieces you’ve made, and their music",
				"Badges, sparks and streak",
				"Your credits, including any you bought",
				"Your settings",
			],
			keep: "Keep my account",
			lead: "You’re signed out now, and everything goes within a few hours. Sign back in before then and nothing is deleted.",
			stays: [
				"If a session ever raised a safety concern, an anonymous record of it: none of your words, no name",
				"If you linked Telegram, Xolace deletes the messages it still can, but Telegram keeps the rest of that chat’s history.",
			],
			title: "Delete your account?",
		},
		data: {
			confirm: "Delete everything",
			done: "Deleting your data. It takes a minute.",
			goes: [
				"Sessions, reflections and Talk",
				"Pieces you’ve made, and their music",
				"What Xolace remembers about you",
				"Your answers from the start",
				"The name Ember calls you",
			],
			keep: "Keep my data",
			lead: "Everything you’ve written goes, now and for good. Your account stays, so you can start again.",
			stays: [
				"Your account and Xolace+",
				"Your settings",
				"Badges, sparks and days showed up",
			],
			title: "Delete all my data?",
		},
	} satisfies Record<SheetKind, DeleteSheetCopy>,
	signOutLeft: {
		confirm: "Sign out",
		lead: "Your account is being deleted. Sign out to finish.",
	},
	stays: "Stays",
	working: "Deleting…",
} as const;

export const PRIVACY_ICONS = {
	check: { android: "check", ios: "checkmark" },
	copy: { android: "mail", ios: "envelope" },
	deleteAccount: {
		android: "person_remove",
		ios: "person.crop.circle.badge.xmark",
	},
	deleteData: { android: "delete", ios: "trash" },
	memory: { android: "lightbulb", ios: "lightbulb" },
	never: { android: "lock", ios: "lock" },
	policy: { android: "description", ios: "doc.text" },
	sessions: { android: "layers", ios: "square.stack.3d.up" },
	share: { android: "share", ios: "point.3.connected.trianglepath.dotted" },
} as const satisfies Record<string, IconName>;
