import type { IconName } from "@/components/shared/icon";
import { creditCount, creditsBuy } from "@/lib/credits/credits-buy";

export const HOME_COPY = {
	brand: "Xolace",
	checking: "Checking…",
	couldNotCheck: "Couldn't check",
	downloading: "Downloading…",
	off: "Off",
	offInDev: "Off in dev",
	on: "On",
	personal: "Personal",
	plus: {
		a11yFree: (credits: string | null) =>
			[
				"Xolace+. Talk it through out loud, keep the quotes that land, and more themes.",
				credits && `${credits}.`,
				"See Xolace+.",
			]
				.filter(Boolean)
				.join(" "),
		a11yPlus: (credits: string | null) =>
			["Xolace+, active.", credits && `${credits}.`].filter(Boolean).join(" "),
		active: "Active",
		/** "≈ 20 min of talk or 12 of music · refills 1 Dec" */
		credits: (credits: number, day: string) =>
			`${creditsBuy(credits)} · refills ${day}`,
		creditsSpoken: (credits: number, day: string) =>
			`${creditCount(credits)} credits, ${creditsBuy(credits)}, refills ${day}`,
		cta: "See Xolace+",
		freeLine:
			"Talk it through out loud, keep the quotes that land, and more themes.",
		name: "Xolace+",
	},
	preferences: "Preferences",
	reopen: "Reopen to apply",
	rows: {
		account: "Account",
		appearance: "Appearance",
		claimGift: "Claim a gift",
		follow: "Follow & Support",
		gifts: "Give a gift",
		mirror: "Mirror",
		notifications: "Notifications",
		privacy: "Privacy & Data",
		updateReady: "Update ready",
		updates: "Check for updates",
		whatsNew: "What's new",
		widget: "Widget",
	},
	signIn: { apple: "Apple", email: "Email", google: "Google" },
	updateAvailable: "Available",
	upToDate: "Up to date",
	version: (version: string) => `Version ${version}`,
	versionUpdate: (date: string) => `Update ${date}`,
} as const;

export const HOME_ICONS = {
	account: { android: "account_circle", ios: "person.crop.circle" },
	appearance: { android: "contrast", ios: "circle.lefthalf.filled" },
	claimGift: { android: "featured_seasonal_and_gifts", ios: "giftcard" },
	follow: { android: "favorite", ios: "heart" },
	gifts: { android: "redeem", ios: "gift" },
	mirror: { android: "format_quote", ios: "quote.bubble" },
	notifications: { android: "notifications", ios: "bell" },
	plus: { android: "auto_awesome", ios: "sparkles" },
	privacy: { android: "shield_lock", ios: "lock.shield" },
	updates: { android: "replay", ios: "arrow.counterclockwise" },
	whatsNew: { android: "auto_awesome", ios: "sparkles" },
	widget: { android: "widgets", ios: "square.grid.2x2" },
} as const satisfies Record<string, IconName>;
