import type { api } from "@xolace/backend/api";
import { normalizeGiftCode } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import type { Reach } from "@/lib/connection/connection-model";
import { GIFTS_COPY } from "../copy";

const C = GIFTS_COPY.claim;

type Outcome = FunctionReturnType<typeof api.gifts.claim.preview>;
/** How the caller's claim of a month of Xolace+ is going (#1028). */
type PlusMonth = FunctionReturnType<typeof api.gifts.claim.plusMonth>;
/** What a gift gives, as the server shows it to whoever holds its code. */
export type GiftView = Extract<Outcome, { ok: true }>["gift"];
/** Why a code can't be claimed. A newer server may send a code this build doesn't know. */
type Refusal = Extract<Outcome, { ok: false }>["code"] | (string & {});

/**
 * Where a claim is: looking the code up, the gift found, claiming it,
 * claimed, or refused. A month of Xolace+ is "starting" while RevenueCat
 * grants it, and "stalled" if that stopped before it did (#1028).
 */
export type ClaimStep =
	| { step: "looking" }
	| { step: "found"; gift: GiftView }
	| { step: "claiming"; gift: GiftView }
	| { step: "starting"; gift: GiftView }
	| { step: "stalled"; gift: GiftView }
	| { step: "claimed"; gift: GiftView }
	| { step: "refused"; code: Refusal }
	| { step: "failed" };

/**
 * The step a lookup or claim's answer leads to: a gift already theirs reads
 * as claimed, a month of Xolace+ being granted for them as starting.
 */
export function stepOf(outcome: Outcome): ClaimStep {
	if (!outcome.ok) {
		return { code: outcome.code, step: "refused" };
	}
	if (outcome.claimed) {
		return { gift: outcome.gift, step: "claimed" };
	}
	return { gift: outcome.gift, step: outcome.starting ? "starting" : "found" };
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
	return {
		gift: step.gift,
		step: status === "started" ? "claimed" : "stalled",
	};
}

type Action = "claim" | "close" | "retry";
type Button = { action: Action; label: string };

/** What the claim sheet draws: a title and line, its buttons, and whether it's waiting. */
export type ClaimView = {
	title: string;
	line: string;
	primary: Button | null;
	secondary: Button | null;
	/** Waiting on the claim itself: its button spins. */
	busy: boolean;
	/** Looking the code up: nothing to show yet. */
	loading: boolean;
	/** The giver's note, when they wrote one (#1026), and how a screen reader introduces it. */
	note: string | null;
	spokenNote: string | null;
};

const B = C.buttons;
const close = (label: string = B.close): Button => ({ action: "close", label });

/** A credit gift's credits; undefined for a month of Xolace+. */
const creditsOf = (gift: GiftView) =>
	gift.kind === "credits" ? gift.credits : undefined;

/** The line for a gift: its credits' or a Plus month's. */
const byKind = <T>(gift: GiftView, credits: (n: number) => T, plusMonth: T) => {
	const n = creditsOf(gift);
	return n === undefined ? plusMonth : credits(n);
};

const sheet = (
	title: string,
	line: string,
	primary: Button | null,
	extra: Partial<ClaimView> = {}
): ClaimView => ({
	busy: false,
	line,
	loading: false,
	note: null,
	primary,
	secondary: null,
	spokenNote: null,
	title,
	...extra,
});

/** The giver's note on the sheet, when the gift carries one. */
const noteOf = (gift: GiftView): Pick<ClaimView, "note" | "spokenNote"> =>
	gift.note
		? { note: gift.note, spokenNote: C.found.spokenNote(gift.note) }
		: { note: null, spokenNote: null };

/** What the gift gives and who from: the giver's name when they signed it, else "Someone". */
const foundLine = ({ name, ...gift }: GiftView) =>
	name
		? byKind(gift, () => C.found.creditsFrom(name), C.found.plusMonthFrom(name))
		: byKind(gift, () => C.found.credits, C.found.plusMonth);

const isKnownRefusal = (code: Refusal): code is keyof typeof C.refused =>
	Object.hasOwn(C.refused, code);

const refusalOf = (code: Refusal) =>
	isKnownRefusal(code) ? C.refused[code] : C.refused.other;

/**
 * The claim sheet for a step. Looking a code up or claiming it needs
 * Xolace: while it can't be reached, say so, "offline" only when the device
 * is. A claim already sent keeps going, since Convex sends it once back.
 */
export function claimView(step: ClaimStep, reach: Reach): ClaimView {
	const waiting = ["looking", "found", "stalled", "failed"].includes(step.step);
	if (waiting && reach !== "reachable") {
		return reach === "offline"
			? sheet(C.connection.offline, C.connection.offlineLine, null, {
					secondary: close(),
				})
			: sheet(C.connection.cantReach, C.connection.cantReachLine, null, {
					secondary: close(),
				});
	}
	switch (step.step) {
		case "looking":
			return sheet(C.looking, "", null, { loading: true });
		case "found":
		case "claiming":
		case "starting":
			return sheet(
				byKind(step.gift, C.what.credits, C.what.plusMonth),
				step.step === "starting" ? C.starting : foundLine(step.gift),
				{ action: "claim", label: B.claim },
				{
					busy: step.step !== "found",
					secondary: close(B.notNow),
					...noteOf(step.gift),
				}
			);
		case "stalled":
			return sheet(
				C.stalled.title,
				C.stalled.line,
				{ action: "claim", label: B.retry },
				{ secondary: close(B.notNow) }
			);
		case "claimed":
			return sheet(
				byKind(step.gift, C.claimed.credits, C.claimed.plusMonth),
				byKind(step.gift, () => C.claimed.line, C.claimed.plusMonthLine),
				close(B.done),
				noteOf(step.gift)
			);
		case "refused": {
			const { title, line } = refusalOf(step.code);
			return sheet(title, line, close());
		}
		default:
			return sheet(
				C.failed.title,
				C.failed.line,
				{ action: "retry", label: B.retry },
				{ secondary: close() }
			);
	}
}

/** What's typed as a code: its stored form, a hint when it can't be one, or nothing yet. */
export function enteredCode(typed: string): { code?: string; hint?: string } {
	if (typed.trim() === "") {
		return {};
	}
	const code = normalizeGiftCode(typed);
	return code === undefined ? { hint: C.enter.hint } : { code };
}
