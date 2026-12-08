import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";

type Outcome = FunctionReturnType<typeof api.gifts.claim.preview>;
/** How the caller's claim of a month of Xolace+ is going (#1028). */
type PlusMonth = FunctionReturnType<typeof api.gifts.claim.plusMonth>;
/** What a gift gives, as the server shows it to whoever holds its code. */
export type GiftView = Extract<Outcome, { ok: true }>["gift"];
/** Why a code can't be claimed. A newer server may send a code this build doesn't know. */
export type Refusal = Extract<Outcome, { ok: false }>["code"] | (string & {});

/**
 * Where a claim is: looking the code up, the gift found, claiming it,
 * claimed, or refused. A month of Xolace+ is "starting" while RevenueCat
 * grants it, and "stalled" if that stopped before it did (#1028). For
 * someone who has Xolace+, it `waits` once claimed, and is "waiting" then
 * (#1029).
 */
export type ClaimStep =
	| { step: "looking" }
	| { step: "found"; gift: GiftView; waits?: true }
	| { step: "claiming"; gift: GiftView; waits?: true }
	| { step: "starting"; gift: GiftView }
	| { step: "stalled"; gift: GiftView }
	| { step: "claimed"; gift: GiftView }
	| { step: "waiting"; gift: GiftView }
	| { step: "refused"; code: Refusal }
	| { step: "failed" };

/**
 * The step a lookup or claim's answer leads to: a gift already theirs reads
 * as claimed (or waiting), a month of Xolace+ being granted for them as starting.
 */
export function stepOf(outcome: Outcome): ClaimStep {
	if (!outcome.ok) {
		return { code: outcome.code, step: "refused" };
	}
	const { gift } = outcome;
	if (outcome.claimed) {
		return { gift, step: outcome.waiting ? "waiting" : "claimed" };
	}
	if (outcome.starting) {
		return { gift, step: "starting" };
	}
	return { gift, step: "found", ...(outcome.waiting && { waits: true }) };
}

/**
 * A month of Xolace+ being started, once the server says how it went:
 * claimed once granted, stalled if the grant stopped. Any other step, or no
 * answer yet, stays as it is.
 */
export function plusMonthStep(
	step: ClaimStep,
	status: PlusMonth | undefined
): ClaimStep {
	if (
		step.step !== "starting" ||
		status === undefined ||
		status === "starting"
	) {
		return step;
	}
	const next = {
		not_started: "stalled",
		started: "claimed",
		waiting: "waiting",
	} as const;
	return { gift: step.gift, step: next[status] };
}
