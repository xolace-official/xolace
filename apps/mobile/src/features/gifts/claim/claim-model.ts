import { normalizeGiftCode } from "@xolace/backend/shared";
import type { Reach } from "@/lib/connection/connection-model";
import { GIFTS_COPY } from "../copy";
import type { ClaimStep, GiftView, Refusal } from "./claim-step";

const C = GIFTS_COPY.claim;

type Action = "claim" | "close" | "retry";
interface Button {
	action: Action;
	disabled?: boolean;
	label: string;
}

/** What the claim sheet draws: a title and line, its buttons, and whether it's waiting. */
export interface ClaimView {
	/** Waiting on the claim or on the month it starts: the claim button spins. */
	busy: boolean;
	line: string;
	/** Looking the code up: nothing to show yet. */
	loading: boolean;
	/** The giver's note, when they wrote one (#1026), and how a screen reader introduces it. */
	note: string | null;
	primary: Button | null;
	secondary: Button | null;
	spokenNote: string | null;
	title: string;
}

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

/**
 * What the gift gives and who from: the giver's name when they signed it,
 * else "Someone". A month that will wait says so (#1029).
 */
const foundLine = ({ name, ...gift }: GiftView, waits = false) => {
	const line = name
		? byKind(gift, () => C.found.creditsFrom(name), C.found.plusMonthFrom(name))
		: byKind(gift, () => C.found.credits, C.found.plusMonth);
	return waits ? `${line} ${C.found.waits}` : line;
};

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
				step.step === "starting"
					? C.starting
					: foundLine(step.gift, step.waits),
				{ action: "claim", label: B.claim },
				{
					busy: step.step !== "found",
					// A month can take over an hour to start (the grant retries),
					// so its sheet closes; only the claim being sent holds it.
					secondary:
						step.step === "starting"
							? close()
							: { ...close(B.notNow), disabled: step.step === "claiming" },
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
		case "waiting":
			return sheet(
				C.waiting.title,
				C.waiting.line,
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
