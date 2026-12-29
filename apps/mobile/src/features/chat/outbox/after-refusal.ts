import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { convexErrorCode } from "@/lib/convex-error-code";
import { type Refusal, refusalOf } from "../thread/refusal";
import type { UnsentMessage } from "./queue";

/** What a message does once the server didn't take it. Those behind it wait with it. */
export type After =
	/** It is out of the way, and the next one goes. */
	| { refusal: Refusal }
	/** So does the next one. Its chat isn't theirs any more, and takes it along (`forgetChat`). */
	| { gone: true }
	/** The same one goes again at once, without what it quotes: the message itself isn't lost. */
	| { unquoted: true }
	/** The same one goes again after `wait`. `failed` counts towards giving up on it. */
	| { failed: boolean; wait: number };

/**
 * Nothing about the message: it waits for chat, or for the sign-in, to be back. One of someone
 * banned waits for the wipe, which comes with the same news.
 */
const NOT_ITS_FAULT: ReadonlySet<string> = new Set([
	ERROR_CODES.accountInactive,
	ERROR_CODES.chatBanned,
	ERROR_CODES.chatNotLive,
	ERROR_CODES.chatWrongAccount,
	ERROR_CODES.notAuthenticated,
	ERROR_CODES.profileNotFound,
	ERROR_CODES.userNotFound,
]);
export const LOOK_AGAIN_MS = 30_000;
/** Before each new try of one the server fails on. Then it gives up, so the rest can go. */
const RETRIES_MS = [2000, 10_000, 30_000];

export function afterRefusal(
	error: unknown,
	{ attempts, quoteOf }: Pick<UnsentMessage, "attempts" | "quoteOf">
): After {
	const code = convexErrorCode(error);
	if (code === ERROR_CODES.chatQuoteUnavailable && quoteOf) {
		return { unquoted: true };
	}
	if (code === ERROR_CODES.rateLimited) {
		return { failed: false, wait: retryAfterOf(error) };
	}
	if (code !== undefined && NOT_ITS_FAULT.has(code)) {
		return { failed: false, wait: LOOK_AGAIN_MS };
	}
	if (code === ERROR_CODES.chatNotFound) {
		return { gone: true };
	}
	const wait = error instanceof ConvexError ? undefined : RETRIES_MS[attempts];
	return wait === undefined
		? { refusal: refusalOf(error) }
		: { failed: true, wait };
}

function retryAfterOf(error: unknown): number {
	const data: unknown = error instanceof ConvexError ? error.data : null;
	return typeof data === "object" &&
		data !== null &&
		"retryAfter" in data &&
		typeof data.retryAfter === "number"
		? data.retryAfter
		: LOOK_AGAIN_MS;
}

/** Whether the server's answer says nothing about what was sent. */
export const isNotItsFault = (error: unknown) =>
	NOT_ITS_FAULT.has(convexErrorCode(error) ?? "");
