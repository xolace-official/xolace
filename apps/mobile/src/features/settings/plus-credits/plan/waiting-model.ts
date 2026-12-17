import type { PlusStatus } from "@/features/purchases/plus-status";
import { formatLocalDate } from "../../day-format";
import { PLUS_CREDITS_COPY as C } from "../copy";
import type { PlusPlan } from "./plan-model";

/** Gifted months of Xolace+ waiting to start (#1029): how many, and when the first starts. */
export interface Waiting {
	waiting?: { title: string; line: string };
}

/**
 * The waiting line for `count` gifted months (#1029): they start once
 * Xolace+ ends, on its end date when it won't renew; soon, for a free user
 * (Plus just ended and the first is being started).
 */
export function waitingOf(
	count: number,
	plus: Exclude<PlusStatus, "loading">,
	plan: PlusPlan | null
): Waiting {
	if (count < 1) {
		return {};
	}
	const W = C.plan.waiting;
	let when: string = W.soon;
	if (plus === "plus") {
		when =
			plan?.renewsOn && !plan.willRenew
				? W.after(formatLocalDate(plan.renewsOn, "full"))
				: W.whenEnds;
	}
	return {
		waiting: { line: W.line(count, when), title: W.title(count) },
	};
}
