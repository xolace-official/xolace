import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { convexErrorCode } from "@/lib/convex-error-code";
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

const isReason = (code: string | undefined): code is NotSentReason =>
	code !== undefined && Object.hasOwn(COPY.notSent.reasons, code);

const untilOf = (data: unknown): number | undefined =>
	typeof data === "object" &&
	data !== null &&
	"until" in data &&
	typeof data.until === "number"
		? data.until
		: undefined;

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
