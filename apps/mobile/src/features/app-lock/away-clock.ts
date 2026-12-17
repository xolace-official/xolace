/**
 * The app lock's away clock (#1135, #1138): whether an absence has reached the timeout.
 * Pure; the model keeps the absence in its state (`AppLockState.away`).
 */
import type { Away, Moment } from "@/features/app-lock/app-lock-types";

/**
 * Our own prompt's passcode screen (`promptLeavesApp`) isn't time away for up to this
 * long. Past it the rest counts, so leaving from that screen can't hold the app open.
 */
export const PROMPT_GRACE_MS = 2 * 60_000;

/**
 * The prompt ended while its screen still covered the app: the return as that screen
 * closes lands within this, so it isn't time away, even on Immediately.
 */
export const PROMPT_SETTLE_MS = 1500;

/** How far the wall clock may run behind the steady one (a time sync) before it's set back. */
const CLOCK_SLACK_MS = 2000;

export const awayFrom = (kind: Away["kind"], { at, steady }: Moment): Away => ({
	at,
	kind,
	steady,
});

/**
 * How long an absence ran, the longer of the two clocks: the steady one may stop while
 * the phone sleeps. A wall clock set back (even partly) or a moment that isn't a number
 * can't prove the timeout hasn't passed, so it reads as forever.
 */
function elapsedSince(away: Moment, back: Moment): number {
	const wall = back.at - away.at;
	const steady = back.steady - away.steady;
	if (!(wall >= steady - CLOCK_SLACK_MS)) {
		return Number.POSITIVE_INFINITY;
	}
	return Math.max(wall, steady);
}

/**
 * The app is back while our prompt's result is still due, past the grace: its screen is
 * gone (destroyed behind the passcode screen on a low-memory phone), so the prompt is over.
 */
export const promptAbandoned = (prompt: Away, back: Moment): boolean =>
	!(elapsedSince(prompt, back) <= PROMPT_GRACE_MS);

/**
 * The prompt ended behind its passcode screen: the settle runs from its result, less any
 * time the prompt took past the grace, so that overrun still counts.
 */
export function settleFrom(prompt: Away, result: Moment): Away {
	const over = Math.max(0, elapsedSince(prompt, result) - PROMPT_GRACE_MS);
	return awayFrom("settle", {
		at: result.at - over,
		steady: result.steady - over,
	});
}

/**
 * The app is back: has this absence reached the timeout? Each check is written so that
 * anything not a number locks.
 */
export function awayExpired(
	away: Away,
	back: Moment,
	timeoutMs: number
): boolean {
	const elapsed = elapsedSince(away, back);
	switch (away.kind) {
		case "prompt":
			return !(
				elapsed <= PROMPT_GRACE_MS || elapsed - PROMPT_GRACE_MS < timeoutMs
			);
		case "settle":
			return !(elapsed <= PROMPT_SETTLE_MS || elapsed < timeoutMs);
		default:
			return !(elapsed < timeoutMs);
	}
}
