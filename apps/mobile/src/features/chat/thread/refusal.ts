import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { convexErrorCode } from "@/lib/convex-error-code";
import { COPY } from "../copy";

/** Why a message didn't send: a code `send` refuses with, or `other`. */
export type NotSentReason = keyof typeof COPY.notSent.reasons;

export interface Refusal {
	reason: NotSentReason;
	/** When a restriction ends. */
	until?: number;
}

const isReason = (code: string | undefined): code is NotSentReason =>
	code !== undefined && Object.hasOwn(COPY.notSent.reasons, code);

/** `other` for a code this build doesn't know, and for anything that isn't a refusal. */
export function refusalOf(error: unknown): Refusal {
	const code = convexErrorCode(error);
	const until =
		error instanceof ConvexError
			? (error.data as { until?: unknown }).until
			: 0;
	return {
		reason: isReason(code) ? code : "other",
		until: typeof until === "number" && until > 0 ? until : undefined,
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
