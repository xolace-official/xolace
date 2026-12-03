import type { IconName } from "@/components/shared/icon";
import { PLUS_TALK_MINUTES } from "@/lib/talk/talk-time";

const plural = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;
const count = (n: number) => n.toLocaleString("en-US");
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
		empty: "Nothing yet. Talks, packs and refills will show here.",
		kind: {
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
		title: "Recent activity",
	},
	balance: {
		allotted: "Allotted credits",
		credits: (n: number) => count(n),
		footnote:
			"1 credit is 1 second of talk. Allotted credits are used first; purchased credits never expire.",
		neverExpire: "Never expire",
		purchased: "Purchased credits",
		refillsOn: (day: string) => `Refills on ${day}`,
		settling: "Updating after your talk…",
		spoken: (title: string, credits: string, minutes: string, note: string) =>
			`${title}: ${credits}, ${minutes}. ${note}.`,
		title: "Credits",
	},
	minutes: {
		about: (n: number) => `≈ ${plural(n, "talk minute", "talk minutes")}`,
		none: "No talk minutes",
		underOne: "Under a talk minute",
	},
	packs: {
		buying: "Buying…",
		footnote: "Talk is the only thing credits pay for, for now.",
		line: (credits: number) => `${count(credits)} credits. Never expire.`,
		offer: (minutes: number) => plural(minutes, "talk minute", "talk minutes"),
		title: "Credit packs",
	},
	plan: {
		annual: "Xolace+ yearly",
		ends: (day: string) => `Ends on ${day}`,
		free: {
			line: `${PLUS_TALK_MINUTES} talk minutes every month, plus everything else`,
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
	},
	title: "Plus & credits",
} as const;

export const PLUS_CREDITS_ICONS = {
	manage: { android: "settings", ios: "gearshape" },
	plus: { android: "auto_awesome", ios: "sparkles" },
	restore: { android: "restore", ios: "arrow.counterclockwise" },
} as const satisfies Record<string, IconName>;
