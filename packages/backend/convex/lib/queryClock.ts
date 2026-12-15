import { v } from "convex/values";

/**
 * The instant a public query reasons about, passed in by its client. A query
 * can't read the clock: Convex reruns it only when the rows it read change, so
 * a `Date.now()` in it is frozen at its first run and every later caller with
 * the same args gets that instant back (CODING_STANDARDS.md, Time and days).
 *
 * The client rounds it to when the answer should change, so the subscription's
 * args change then and no more often: mobile's `useQueryNow`
 * (`apps/mobile/src/lib/convex/use-query-now.ts`) rounds down to a step and
 * never before the device's local midnight. Optional: builds before it omit it.
 *
 * An internal query takes it from its caller, the action or mutation that
 * read the clock (an action's `ctx.runQuery` is cached the same way). Optional
 * there only for an action that began before the deploy and sends none.
 */
export const queryNowArg = v.optional(v.number());

/**
 * The caller's `now`, or for a caller that sends none (a build from before
 * the query took it, an action begun before the deploy), the clock as it was
 * always read there: frozen until a row the query reads changes.
 *
 * DEPRECATED(remove-after: app >= first version that sends `now`): only
 * builds from before the query took `now` reach the clock read; make `now`
 * required, and drop this, once no store-published client omits it
 * (`DEPRECATIONS.md`). Deliberately outside any query, so the
 * `no-date-now-in-query` plugin (lexical) doesn't flag what is kept on purpose.
 */
export function clientNow(now: number | undefined): number {
	return now ?? Date.now();
}
