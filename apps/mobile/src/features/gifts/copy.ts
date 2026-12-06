import type { IconName } from "@/components/shared/icon";
import { creditCount, creditsBuy } from "@/lib/credits/credits-buy";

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
				`${title}, bought ${day}. Code ${code.split("").join(" ")}. ${claimed}. Share its link.`,
			title: "Gifts you've given",
		},
		offers: {
			buying: "Buying…",
			footnote:
				"They get them as purchased credits, which never expire. Your own credits don't change.",
			line: (credits: number) => creditsBuy(credits),
			offer: (credits: number) => `${creditCount(credits)} credits`,
			title: "Give credits",
		},
		ready: {
			copied: "Code copied",
			copy: "Copy code",
			line: "Send them the link, or read them the code. It never expires.",
			share: "Share link",
			title: (credits: number) =>
				`${creditCount(credits)} credits, ready to give`,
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
	},
} as const;

export const GIFTS_ICONS = {
	copy: { android: "content_copy", ios: "doc.on.doc" },
	gift: { android: "redeem", ios: "gift" },
	share: { android: "share", ios: "square.and.arrow.up" },
} as const satisfies Record<string, IconName>;
