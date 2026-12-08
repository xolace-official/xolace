import { ERROR_CODES } from "@xolace/backend/shared";
import type { IconName } from "@/components/shared/icon";
import { creditCount, creditsBuy } from "@/lib/credits/credits-buy";

/** A code read out a character at a time, a pause between its groups: "K 7 Q X, 2 9 P M". */
const spokenCode = (code: string) =>
	code
		.split("-")
		.map((group) => group.split("").join(" "))
		.join(", ");

/** What a gift gives, as its title: "1,200 credits", "A month of Xolace+". */
const what = {
	credits: (credits: number) => `${creditCount(credits)} credits`,
	plusMonth: "A month of Xolace+",
};

/** Every string about gifts (#1024, #1025, #1026), in the root glossary's words (gift, giver, claim). */
export const GIFTS_COPY = {
	claim: {
		buttons: {
			claim: "Claim gift",
			close: "Close",
			done: "Done",
			notNow: "Not now",
			retry: "Try again",
		},
		claimed: {
			credits: (credits: number) => `${what.credits(credits)} are yours`,
			line: "They're in your purchased credits and never expire.",
			plusMonth: "Your month of Xolace+ is yours",
			plusMonthLine: "It lasts one calendar month from the day it started.",
		},
		connection: {
			cantReach: "Can't reach Xolace right now",
			cantReachLine: "Try again in a moment.",
			offline: "Claiming a gift needs a connection",
			offlineLine: "You're offline. Try again once you're back online.",
		},
		/** Settings › Claim a gift: where the code is typed. */
		enter: {
			footnote:
				"Whoever gave you the gift has its code. Case and dashes don't matter.",
			hint: "Gift codes have 8 letters and numbers, like K7QX-29PM.",
			label: "Gift code",
			next: "Continue",
			placeholder: "K7QX-29PM",
		},
		failed: {
			line: "Something went wrong on our side.",
			title: "Couldn't open this gift",
		},
		found: {
			credits:
				"Someone gave you credits. Claim them to add them to your purchased credits. They never expire.",
			/** The giver signed it (#1026). */
			creditsFrom: (name: string) =>
				`${name} gave you credits. Claim them to add them to your purchased credits. They never expire.`,
			plusMonth: "Someone gave you a month of Xolace+.",
			plusMonthFrom: (name: string) => `${name} gave you a month of Xolace+.`,
			/** How a screen reader introduces the giver's note. */
			spokenNote: (note: string) => `Their note: ${note}`,
			/** Claimed by someone who has Xolace+, the month waits (#1029). */
			waits:
				"It starts once the Xolace+ you have now ends, so none of it is lost.",
		},
		looking: "Opening your gift…",
		/**
		 * "Have a gift code?" (#1027): from the sign-in screen, where the code is
		 * kept until sign-in and signup finish, and once after onboarding.
		 */
		prompt: {
			keepLine:
				"Enter it now and it'll be waiting for you once you're signed in.",
			line: "If someone gave you a gift, enter its code to claim it.",
			saved: {
				line: "It opens once you've signed in, ready to claim.",
				title: "Your gift is saved",
			},
			title: "Have a gift code?",
		},
		refused: {
			[ERROR_CODES.giftAlreadyClaimed]: {
				line: "Each gift can be claimed once.",
				title: "This gift has been claimed",
			},
			[ERROR_CODES.giftCancelled]: {
				line: "It can't be claimed any more. Ask whoever sent it.",
				title: "This gift was cancelled",
			},
			[ERROR_CODES.giftCodeUnknown]: {
				line: "Check the code with whoever sent it, then try again.",
				title: "We can't find that gift",
			},
			[ERROR_CODES.giftOwn]: {
				line: "Gifts are for someone else. Send them its link or code.",
				title: "This is a gift you gave",
			},
			other: {
				line: "Ask whoever sent it to check it.",
				title: "This gift can't be claimed",
			},
			[ERROR_CODES.rateLimited]: {
				line: "Try again in a little while.",
				title: "Too many tries for now",
			},
		},
		stalled: {
			line: "Your gift is still yours. Try again in a moment.",
			title: "Xolace+ didn't start yet",
		},
		/** A month of Xolace+ while RevenueCat grants it (#1028). */
		starting: "Starting your month of Xolace+…",
		/** Claimed by someone who has Xolace+: it waits for that to end (#1029). */
		waiting: {
			line: "It starts once the Xolace+ you have now ends. Plus & credits shows it waiting.",
			title: "Your month of Xolace+ is waiting",
		},
		what,
	},
	give: {
		/** The "I hear you." sheet, when a note reads as a crisis (#1026). */
		care: {
			body: "What you wrote sounds heavier than a regular hard day. You don't have to hold it alone. There are people trained for moments like this.",
			breathe: "Breathe with me first",
			notNow: "Not right now",
			show: "Show me who I can talk to",
			talk: "Talk to a Xolacer",
			title: "I hear you.",
		},
		given: {
			claimed: "Claimed",
			empty: "Gifts you buy show here, with their code and link.",
			/** "6 Dec 2026 · K7QX-29PM" */
			line: (day: string, code: string) => `${day} · ${code}`,
			notClaimed: "Not claimed yet",
			spoken: (title: string, day: string, code: string, claimed: string) =>
				`${title}, bought ${day}. Code ${spokenCode(code)}. ${claimed}. Shows its code and link.`,
			title: "Gifts you've given",
		},
		offers: {
			buying: "Buying…",
			footnote:
				"Credits arrive as purchased credits, which never expire. What you hold doesn't change.",
			/** The footnote while a month of Xolace+ is for sale too. */
			footnotePlusMonth:
				"Credits arrive as purchased credits, which never expire. A month of Xolace+ starts when they claim it, or once the Xolace+ they have ends. What you hold doesn't change.",
			line: (credits: number) => creditsBuy(credits),
			plusMonthLine: "Starts when they claim it",
			title: "Choose a gift",
		},
		ready: {
			copied: "Code copied",
			copy: "Copy code",
			line: "Send them the link, or read them the code. It never expires.",
			/** A gift given before, picked from the list: "Bought 6 Dec 2026 · Claimed" */
			past: (day: string, claimed: string) => `Bought ${day} · ${claimed}`,
			share: "Share link",
			spokenCode,
			title: (what: string) => `${what}, ready to give`,
		},
		/** What the share sheet sends: the link, with the code as the fallback. */
		share: (link: string, code: string) =>
			`I got you a gift on Xolace 💛\n\nOpen it here: ${link}\n\nOr enter this code in the app: ${code}`,
		/** Signing the gift before buying it (#1026). */
		sign: {
			checking: "Checking…",
			/** "120/200", once something is typed. */
			count: (typed: number, max: number) => `${typed}/${max}`,
			failed:
				"We couldn't check your note just now. Try again, or buy the gift without it.",
			footnote:
				"Both are optional. Whoever opens the gift sees them before claiming it. Leave the name empty to give it anonymously.",
			name: "From",
			namePlaceholder: "Your name",
			note: "Note",
			notePlaceholder: "A few words for them",
			notSigned: "Your gift is ready, without your note",
			notSignedHint:
				"We couldn't add your name and note to it. Its code and link work as they are.",
			rateLimited: "Too many checks for now. Try again in a little while.",
			title: "Sign your gift",
		},
		status: {
			failed: "Purchase didn't go through",
			failedHint: "Please try again.",
			onItsWay:
				"Your gift is on its way. Its code will show under Gifts you've given in a few minutes.",
			recording: "Making your gift…",
		},
		title: "Give a gift",
		what,
	},
} as const;

export const GIFTS_ICONS = {
	copy: { android: "content_copy", ios: "doc.on.doc" },
	gift: { android: "redeem", ios: "gift" },
	share: { android: "share", ios: "square.and.arrow.up" },
} as const satisfies Record<string, IconName>;
