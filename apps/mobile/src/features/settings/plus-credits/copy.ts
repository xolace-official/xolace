import { TALK_CREDITS_PER_MINUTE } from "@xolace/backend/shared";
import type { IconName } from "@/components/shared/icon";
import {
	CREDITS_PAY_FOR,
	creditCount,
	creditsBuy,
	PLUS_MONTHLY_CREDITS,
} from "@/lib/credits/credits-buy";

const count = creditCount;
/** A signed count with a true minus sign: "+1,200", "−540"; a bare "0". */
function signed(n: number) {
	if (n === 0) {
		return "0";
	}
	return `${n < 0 ? "−" : "+"}${count(Math.abs(n))}`;
}

/** Every string on "Plus & credits" (#970), in the root glossary's words. */
export const PLUS_CREDITS_COPY = {
	activity: {
		empty: "Nothing yet. Talks, pieces, packs and refills will show here.",
		kind: {
			gift: (n: number) => `Gift · ${signed(n)}`,
			goodwill: (n: number) => `Goodwill · ${signed(n)}`,
			other: (n: number) => `Adjustment · ${signed(n)}`,
			pack: (n: number) => `Pack · ${signed(n)}`,
			packRefund: (n: number) => `Refund · ${signed(n)}`,
			piece: (n: number) => `Made a piece · ${signed(n)}`,
			piecePending: "Making a piece",
			plusEnded: (n: number) => `Xolace+ ended · ${signed(n)}`,
			plusStarted: (n: number) => `Xolace+ started · ${signed(n)}`,
			refill: "Monthly refill",
			talk: (n: number) => `Talk · ${signed(n)}`,
			talkPending: "Talk · in progress",
		},
		/** How long a talk ran, from what it used: "≈ 9 min of talk". */
		talkLength: (credits: number) => {
			const minutes = Math.floor(credits / TALK_CREDITS_PER_MINUTE);
			return minutes > 0
				? `≈ ${minutes} min of talk`
				: "Under a minute of talk";
		},
		title: "Recent activity",
	},
	balance: {
		allotted: "Allotted credits",
		credits: (n: number) => count(n),
		footnote: `${CREDITS_PAY_FOR} Allotted credits are used first; purchased credits never expire.`,
		neverExpire: "Never expire",
		purchased: "Purchased credits",
		refillsOn: (day: string) => `Refills on ${day}`,
		settling: "Updating after your talk…",
		spoken: (title: string, credits: string, buys: string, note: string) =>
			`${title}: ${credits}, ${buys}. ${note}.`,
		title: "Credits",
	},
	/** What credits buy, in talk and music: "≈ 20 min of talk or 12 of music". */
	buys: creditsBuy,
	packs: {
		buying: "Buying…",
		footnote: `Spend them on talks and pieces. ${CREDITS_PAY_FOR}`,
		line: (credits: number) => `${creditsBuy(credits)}. Never expire.`,
		offer: (credits: number) => `${count(credits)} credits`,
		title: "Credit packs",
	},
	plan: {
		annual: "Xolace+ yearly",
		ends: (day: string) => `Ends on ${day}`,
		free: {
			line: `${count(PLUS_MONTHLY_CREDITS)} credits every month for talks and pieces, plus everything else`,
			title: "Get Xolace+",
		},
		manage: "Manage subscription",
		monthly: "Xolace+ monthly",
		plus: "Xolace+",
		price: {
			annual: (p: string) => `${p}/yr`,
			monthly: (p: string) => `${p}/mo`,
		},
		renews: (day: string) => `Renews on ${day}`,
		restore: "Restore purchases",
		restoreNote: {
			android:
				"Already have Xolace+ on this Google account? This brings it back.",
			ios: "Already have Xolace+ on this Apple ID? This brings it back.",
		},
		restoring: "Restoring…",
		title: "Xolace+",
		/** Gifted months of Xolace+ waiting for this one to end (#1029). */
		waiting: {
			after: (day: string) => `after ${day}`,
			line: (months: number, when: string) =>
				months > 1 ? `The first starts ${when}` : `Starts ${when}`,
			soon: "soon",
			title: (months: number) =>
				months > 1
					? `${months} Xolace+ months waiting`
					: "Xolace+ month waiting",
			whenEnds: "when your current Xolace+ ends",
		},
	},
	title: "Plus & credits",
} as const;

export const PLUS_CREDITS_ICONS = {
	manage: { android: "settings", ios: "gearshape" },
	plus: { android: "auto_awesome", ios: "sparkles" },
	restore: { android: "restore", ios: "arrow.counterclockwise" },
	waiting: { android: "redeem", ios: "gift" },
} as const satisfies Record<string, IconName>;
