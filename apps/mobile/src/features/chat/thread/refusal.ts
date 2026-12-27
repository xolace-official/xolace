import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { convexErrorCode } from "@/lib/convex-error-code";
import type { Closed } from "../chat-model";
import { COPY } from "../copy";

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

/** As it stands now: the chat rested then, and has been picked back up or has ended since. */
export function asOfNow(refusal: Refusal, closed: Closed | undefined): Refusal {
	if (refusal.reason !== ERROR_CODES.chatResting || closed?.canPickUp) {
		return refusal;
	}
	if (closed?.ended) {
		return { reason: ERROR_CODES.chatEnded };
	}
	return closed ? refusal : { reason: "other" };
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

/** In place of the composer, and under a message refused for the same reason. */
export const restrictedUntil = (until: number) =>
	COPY.restrictedUntil(
		new Date(until).toLocaleString(undefined, {
			day: "numeric",
			hour: "numeric",
			minute: "2-digit",
			month: "short",
		})
	);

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
