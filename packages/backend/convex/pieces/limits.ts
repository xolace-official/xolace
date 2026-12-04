/**
 * How many pieces a maker may make (#1002): ten a local day, counting only
 * pieces charged or still making, so a refused or failed one gives its slot
 * back; and how many times a day their words may be checked, refused or not.
 */
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { rateLimiter } from "../lib/rateLimits";
import { dayStartMs, localDayKey } from "../streaks/activityLog";
import { profileTimezone } from "../streaks/state";

/** Pieces a maker may make in a local day (#982). */
export const PIECES_PER_DAY = 10;
/**
 * Words checks a maker may spend in a local day: each is moderation and a
 * classifier call, and a refusal gives its piece slot back, so the cap on
 * pieces never bounds them. Room for ten pieces and their fixable retries.
 */
const WORDS_CHECKS_PER_DAY = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * The most rows a local day can hold: every piece row passed a words check
 * first, and those are capped well below this.
 */
const DAY_ROWS_MAX = 100;

/** The instant the maker's own day began. */
async function todayStart(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const timezone = await profileTimezone(ctx, profile);
	return dayStartMs(localDayKey(now, timezone), timezone);
}

/** How many of today's pieces count toward the cap, in the maker's own day. */
export async function piecesToday(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const dayStart = await todayStart(ctx, profile, now);
	const today = await ctx.db
		.query("pieces")
		.withIndex("by_emotionalProfileId_and_requestedAt", (q) =>
			q.eq("emotionalProfileId", profile._id).gte("requestedAt", dayStart)
		)
		.take(DAY_ROWS_MAX);
	return today.filter((p) => p.state !== "failed" && p.state !== "refused")
		.length;
}

/**
 * Spends one of today's words checks; false once they're spent. A fixed
 * window the rate limiter keeps by name, inline (letters' `letterCheck` is
 * registered): it starts at the maker's midnight the first time, then runs
 * a day at a time from there.
 */
export async function spendWordsCheck(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const { ok } = await rateLimiter.limit(ctx, "pieceWordsCheck", {
		config: {
			kind: "fixed window",
			period: DAY_MS,
			rate: WORDS_CHECKS_PER_DAY,
			start: await todayStart(ctx, profile, now),
		},
		key: profile._id,
	});
	return ok;
}
