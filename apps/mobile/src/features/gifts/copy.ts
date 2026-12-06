import type { IconName } from "@/components/shared/icon";
import { creditCount, creditsBuy } from "@/lib/credits/credits-buy";

/** A code read out a character at a time, a pause between its groups: "K 7 Q X, 2 9 P M". */
const spokenCode = (code: string) =>
	code
		.split("-")
		.map((group) => group.split("").join(" "))
		.join(", ");

/** Every string about gifts (#1024), in the root glossary's words (gift, giver, claim). */
export const GIFTS_COPY = {
	give: {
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
				"They get them as purchased credits, which never expire. Your own credits don't change.",
			line: (credits: number) => creditsBuy(credits),
			title: "Give credits",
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
		status: {
			failed: "Purchase didn't go through",
			failedHint: "Please try again.",
			onItsWay:
				"Your gift is on its way. Its code will show under Gifts you've given in a few minutes.",
			recording: "Making your gift…",
		},
		title: "Give a gift",
		/** What a gift gives, as its title: "1,200 credits", "A month of Xolace+". */
		what: {
			credits: (credits: number) => `${creditCount(credits)} credits`,
			plusMonth: "A month of Xolace+",
		},
	},
} as const;

export const GIFTS_ICONS = {
	copy: { android: "content_copy", ios: "doc.on.doc" },
	gift: { android: "redeem", ios: "gift" },
	share: { android: "share", ios: "square.and.arrow.up" },
} as const satisfies Record<string, IconName>;
