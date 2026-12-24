import { v } from "convex/values";

/**
 * The instant a public query reasons about, passed in by its client. A query
 * can't read the clock: Convex reruns it only when the rows it read change, so
 * a `Date.now()` in it is frozen at its first run.
 *
 * The client rounds it to when the answer should change, so the subscription's
 * args change then and no more often. Optional: builds before it omit it.
 *
 * An internal query takes it from its caller, the action or mutation that
 * read the clock. Optional there only for an action that began before the
 * deploy and sends none.
 */
export const queryNowArg = v.optional(v.number());

/**
 * DEPRECATED(remove-after: app >= first version that sends `now`): only
 * builds from before the query took `now` reach the clock read; make `now`
 * required, and drop this, once no store-published client omits it
 * (`DEPRECATIONS.md`). Deliberately outside any query, so the
 * clock-in-query Biome plugin (lexical) doesn't flag what is kept on purpose.
 */
export function clientNow(now: number | undefined): number {
	return now ?? Date.now();
}

const HOUR_MS = 3_600_000;

/**
 * `v.number()` takes NaN and the infinities. NaN gets through `Math.min` and
 * `Math.max`, compares false with every time and sorts after them all in an index,
 * so a hold or a window it reached would be off.
 */
const realOr = (now: number | undefined, server: number) =>
	now !== undefined && Number.isFinite(now) ? now : server;

/**
 * The client's `now`, within an hour of the server's: for a query whose client
 * rounds it to the hour, where a phone's wrong clock would change the answer.
 */
export function hourlyNow(now: number | undefined): number {
	const server = Date.now();
	return Math.min(
		Math.max(realOr(now, server), server - HOUR_MS),
		server + HOUR_MS
	);
}

/**
 * The client's `now`, never later than the server's: for what a query shows only
 * once a time has passed, so a client can't see it early by sending a later one.
 */
export function pastNow(now: number): number {
	return Math.min(now, Date.now());
}

const GATE_SLACK_MS = 2 * 86_400_000;

export function gateNow(now: number | undefined): number {
	const server = Date.now();
	return Math.max(realOr(now, server), server - GATE_SLACK_MS);
}
