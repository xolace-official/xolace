import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { convexErrorCode } from "@/lib/convex-error-code";
import { type Refusal, refusalOf } from "../thread/refusal";

/** What a message does once the server didn't take it. Those behind it wait with it. */
export type After =
	/** It is out of the way, and the next one goes. */
	| { refusal: Refusal }
	/** So does the next one, and nobody could see this one: its chat isn't there to open. */
	| { gone: true }
	/** The same one goes again after `wait`. `failed` counts towards giving up on it. */
	| { failed: boolean; wait: number };

/** Nothing about the message: it waits for chat, or for the sign-in, to be back. */
const NOT_ITS_FAULT: ReadonlySet<string> = new Set([
	ERROR_CODES.chatNotLive,
	ERROR_CODES.chatWrongAccount,
	// What `lib/auth.ts` refuses with while an account is signed out, or still being made.
	"account_inactive",
	"not_authenticated",
	"profile_not_found",
	"user_not_found",
]);
export const LOOK_AGAIN_MS = 30_000;
/** Before each new try of one the server fails on. Then it gives up, so the rest can go. */
const RETRIES_MS = [2000, 10_000, 30_000];

export function afterRefusal(error: unknown, attempts: number): After {
	const code = convexErrorCode(error);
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
