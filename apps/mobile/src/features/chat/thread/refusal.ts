import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { convexErrorCode } from "@/lib/convex-error-code";
import type { Closed } from "../chat-model";
import { COPY } from "../copy";
import { dateAndTime } from "../times";

/**
 * Why a message didn't send: a code `send` refuses with, `expired` for one that waited a day, or
 * `other`.
 */
export type NotSentReason = keyof typeof COPY.notSent.reasons;

export interface Refusal {
	reason: NotSentReason;
	/** When a restriction ends. */
	until?: number;
}

type EditReason = keyof typeof COPY.unsentEdit.reasons;

/** Why the server didn't take an edit: one of its own reasons, or one that `send` has too. */
export interface EditRefusal extends Omit<Refusal, "reason"> {
	reason: EditReason | NotSentReason;
}

const isEditReason = (code: string | undefined): code is EditReason =>
	code !== undefined && Object.hasOwn(COPY.unsentEdit.reasons, code);

const isReason = (code: string | undefined): code is NotSentReason =>
	code !== undefined && Object.hasOwn(COPY.notSent.reasons, code);

const untilOf = (data: unknown): number | undefined =>
	typeof data === "object" &&
	data !== null &&
	"until" in data &&
	typeof data.until === "number"
		? data.until
		: undefined;

/** What can be over by the time they look. */
const PASSING: ReadonlySet<EditRefusal["reason"]> = new Set([
	ERROR_CODES.chatLocked,
	ERROR_CODES.chatResting,
	ERROR_CODES.chatRestricted,
]);

/**
 * As it stands now: the chat rested then, say, and has been picked back up, was locked or has
 * ended since.
 */
export function asOfNow<R extends EditRefusal>(
	refusal: R,
	closed: Closed | undefined
): R | Refusal {
	if (!PASSING.has(refusal.reason)) {
		return refusal;
	}
	if (!closed) {
		return { reason: "other" };
	}
	if (closed.ended) {
		return { reason: ERROR_CODES.chatEnded };
	}
	return closed.canPickUp
		? { reason: ERROR_CODES.chatResting }
		: (closed.stops ?? refusal);
}

/** The same for an edit. `isLate`: its time is up, so they aren't told to try again. */
export function editAsOfNow(
	refusal: EditRefusal,
	closed: Closed | undefined,
	isLate: boolean
): EditRefusal {
	const now = asOfNow(refusal, closed);
	return isLate && now.reason === "other"
		? { reason: ERROR_CODES.chatEditTooLate }
		: now;
}

/** Nothing says it can't be sent, so they can try. */
export const canSendAgain = ({ reason }: Refusal) =>
	reason === "expired" || reason === "other";

/** `other` for a code this build doesn't know, and for anything that isn't a refusal. */
export function refusalOf(error: unknown): Refusal {
	const code = convexErrorCode(error);
	return {
		reason: isReason(code) ? code : "other",
		until: error instanceof ConvexError ? untilOf(error.data) : undefined,
	};
}

const restrictedUntil = (until: number) =>
	COPY.restrictedUntil(dateAndTime(until));

export const reasonText = ({ reason, until }: Refusal): string =>
	reason === ERROR_CODES.chatRestricted && until
		? restrictedUntil(until)
		: COPY.notSent.reasons[reason];

export function editRefusalOf(error: unknown): EditRefusal {
	const code = convexErrorCode(error);
	return isEditReason(code) ? { reason: code } : refusalOf(error);
}

export const editReasonText = ({ reason, until }: EditRefusal): string =>
	isEditReason(reason)
		? COPY.unsentEdit.reasons[reason]
		: reasonText({ reason, until });
