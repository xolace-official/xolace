import { TALK_CREDITS_PER_MINUTE } from "@xolace/backend/shared";
import { PLUS_CREDITS_COPY as C } from "./copy";

/** "1 December" for a local date ("YYYY-MM-DD"): read as UTC, so no timezone shifts it. */
const LONG_DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
});
const dayOf = (date: string) => LONG_DAY.format(new Date(`${date}T00:00:00Z`));

/** The talk minutes `credits` buy, rounded down: never "≈ 0". */
export function talkMinutes(credits: number): string {
	const minutes = Math.floor(credits / TALK_CREDITS_PER_MINUTE);
	if (minutes > 0) {
		return C.minutes.about(minutes);
	}
	return credits > 0 ? C.minutes.underOne : C.minutes.none;
}

/** The user's credits (`credits.balance.mine`); undefined while loading. */
export type BalanceInput =
	| {
			allotted: number;
			purchased: number;
			refillsOn: string;
			settling: boolean;
	  }
	| undefined;

export type Bucket = { credits: string; line: string; a11y: string };

export type BalanceView =
	| { kind: "loading" }
	/** A talk's hold is out of the balance until its charge lands: no number. */
	| { kind: "settling"; line: string }
	| { kind: "ready"; allotted: Bucket; purchased: Bucket };

function bucket(title: string, credits: number, note: string): Bucket {
	const shown = C.balance.credits(credits);
	const minutes = talkMinutes(credits);
	return {
		a11y: C.balance.spoken(title, shown, minutes, note),
		credits: shown,
		line: `${minutes} · ${note}`,
	};
}

/**
 * The balance split into allotted credits (with the next refill) and
 * purchased ones (never expire), each beside its talk minutes. Nothing
 * while it loads, and no number while a talk settles: never a wrong one.
 */
export function balanceView(credits: BalanceInput): BalanceView {
	if (!credits) {
		return { kind: "loading" };
	}
	if (credits.settling) {
		return { kind: "settling", line: C.balance.settling };
	}
	return {
		allotted: bucket(
			C.balance.allotted,
			credits.allotted,
			C.balance.refillsOn(dayOf(credits.refillsOn))
		),
		kind: "ready",
		purchased: bucket(
			C.balance.purchased,
			credits.purchased,
			C.balance.neverExpire
		),
	};
}
