import { formatLocalDate } from "../day-format";
import { PLUS_CREDITS_COPY as C } from "./copy";

/** The user's credits (`credits.balance.mine`); undefined while loading. */
export type BalanceInput =
	| {
			allotted: number;
			purchased: number;
			refillsOn: string;
			settling: boolean;
	  }
	| undefined;

export interface Bucket {
	a11y: string;
	credits: string;
	line: string;
}

export type BalanceView =
	| { kind: "loading" }
	/** A talk's hold is out of the balance until its charge lands: no number. */
	| { kind: "settling"; line: string }
	| { kind: "ready"; allotted: Bucket; purchased: Bucket };

function bucket(title: string, credits: number, note: string): Bucket {
	const shown = C.balance.credits(credits);
	const buys = C.buys(credits);
	return {
		a11y: C.balance.spoken(title, shown, buys, note),
		credits: shown,
		line: `${buys} · ${note}`,
	};
}

/**
 * The balance split into allotted credits (with the next refill) and
 * purchased ones (never expire), each beside what it buys in talk and music. Nothing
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
			C.balance.refillsOn(formatLocalDate(credits.refillsOn, "long"))
		),
		kind: "ready",
		purchased: bucket(
			C.balance.purchased,
			credits.purchased,
			C.balance.neverExpire
		),
	};
}
