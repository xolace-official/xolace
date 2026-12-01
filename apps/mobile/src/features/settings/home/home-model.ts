import type { PlusStatus } from "@/features/purchases/plus-status";
import { HOME_COPY as C } from "@/features/settings/home/copy";

export type ThemeMode = "system" | "light" | "dark";

export const modeLabel = (mode: ThemeMode) =>
	({ dark: "Dark", light: "Light", system: "System" })[mode];

export const toneLabel = (tone: string | undefined) =>
	tone ? tone.charAt(0).toUpperCase() + tone.slice(1) : undefined;

export const notificationsLabel = (enabled: boolean | undefined) => {
	if (enabled === undefined) {
		return;
	}
	return enabled ? C.on : C.off;
};

export type SignIn = "apple" | "google" | "email";

export function signInOf(providers: readonly string[]): SignIn {
	const provider = (providers[0] ?? "").toLowerCase();
	if (provider.includes("apple")) {
		return "apple";
	}
	if (provider.includes("google")) {
		return "google";
	}
	return "email";
}

/**
 * The user's credits for the card (`credits.balance.mine`); undefined while
 * loading. `settling`: a talk's hold is out of the total until its charge
 * lands, so the minutes aren't shown until then.
 */
export type CardCredits =
	| { talkMinutes: number; refillsOn: string; settling?: boolean }
	| undefined;

export type PlusCard =
	| { kind: "loading"; a11y: string; opensPaywall: false }
	| { kind: "free"; a11y: string; opensPaywall: true; line: string | null }
	| { kind: "plus"; a11y: string; opensPaywall: false; line: string | null };

const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});
const LONG_DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
});

/** "1 Dec" / "1 December" for a local date ("YYYY-MM-DD"): read as UTC, so no timezone shifts it. */
const dayOf = (date: string, format: Intl.DateTimeFormat) =>
	format.format(new Date(`${date}T00:00:00Z`));

/** The credits line and its spoken form, or nulls while they load or settle. */
function creditsLines(credits: CardCredits) {
	if (!credits || credits.settling) {
		return { line: null, spoken: null };
	}
	return {
		line: C.plus.credits(
			credits.talkMinutes,
			dayOf(credits.refillsOn, SHORT_DAY)
		),
		spoken: C.plus.creditsSpoken(
			credits.talkMinutes,
			dayOf(credits.refillsOn, LONG_DAY)
		),
	};
}

/**
 * The Settings Plus card (#966): every user's credits as talk minutes and
 * the refill date. While Plus status loads it is neutral (no offer, no
 * minutes); while the credits load or a talk's charge settles it has no
 * line, never an empty one or a misleading zero.
 */
export function plusCard(plus: PlusStatus, credits: CardCredits): PlusCard {
	if (plus === "loading") {
		return { a11y: C.plus.name, kind: "loading", opensPaywall: false };
	}
	const { line, spoken } = creditsLines(credits);
	if (plus === "free") {
		return {
			a11y: C.plus.a11yFree(spoken),
			kind: "free",
			line,
			opensPaywall: true,
		};
	}
	return {
		a11y: C.plus.a11yPlus(spoken),
		kind: "plus",
		line,
		opensPaywall: false,
	};
}

export type UpdateStatus = {
	enabled: boolean;
	checking: boolean;
	downloading: boolean;
	available: boolean;
	pending: boolean;
	result: "up-to-date" | "failed" | null;
};

export function updateRow(s: UpdateStatus): { label: string; value: string } {
	const label = s.pending ? C.rows.updateReady : C.rows.updates;
	if (!s.enabled) {
		return { label, value: C.offInDev };
	}
	if (s.checking) {
		return { label, value: C.checking };
	}
	if (s.downloading) {
		return { label, value: C.downloading };
	}
	if (s.pending) {
		return { label, value: C.reopen };
	}
	if (s.available) {
		return { label, value: C.updateAvailable };
	}
	if (s.result === "up-to-date") {
		return { label, value: C.upToDate };
	}
	return { label, value: s.result === "failed" ? C.couldNotCheck : "" };
}

export const versionLabel = (v: {
	version: string | undefined;
	updateDate: string | null;
	channel: string | null;
}) =>
	[
		v.version && C.version(v.version),
		v.updateDate && C.versionUpdate(v.updateDate),
		v.channel !== "production" && v.channel,
	]
		.filter(Boolean)
		.join(" · ");
