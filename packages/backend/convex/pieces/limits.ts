/**
 * How many pieces a maker may make (#1002): ten a local day, counting only
 * pieces charged or still making, so a refused or failed one gives its slot
 * back and a deleted one doesn't; and how many times a day their words may be checked, refused or not.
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
/**
 * Longer than any local day (25 hours on the day clocks go back), so one
 * day's window never resets before that day ends.
 */
const LONGEST_DAY_MS = 25 * 60 * 60 * 1000;
/**
 * The most rows a local day can hold: every piece row passed a words check
 * first, and those are capped well below this.
 */
const DAY_ROWS_MAX = 100;

/** The maker's own day: its key and the instant it began. */
async function localDay(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const timezone = await profileTimezone(ctx, profile);
	const key = localDayKey(now, timezone);
	return { key, start: dayStartMs(key, timezone) };
}

/** How many of today's pieces count toward the cap, in the maker's own day. */
export async function piecesToday(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const { key, start: dayStart } = await localDay(ctx, profile, now);
	const pieces = await ctx.db
		.query("pieces")
		.withIndex("by_emotionalProfileId_and_requestedAt", (q) =>
			q.eq("emotionalProfileId", profile._id).gte("requestedAt", dayStart)
		)
		.take(DAY_ROWS_MAX);
	const kept = pieces.filter(
		(p) => p.state !== "failed" && p.state !== "refused"
	).length;
	const removed = await removalsOf(ctx, profile);
	return kept + (removed?.day === key ? removed.count : 0);
}

const removalsOf = (ctx: QueryCtx, profile: Doc<"emotional_profiles">) =>
	ctx.db
		.query("piece_removals")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profile._id)
		)
		.unique();

/**
 * Keeps a ready piece the maker deletes counted toward the day it was made
 * (#1007), if that is today in their own day: its row is gone, so
 * `piecesToday` would otherwise give its slot back.
 */
export async function countRemoval(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	requestedAt: number,
	now: number
) {
	const { key, start } = await localDay(ctx, profile, now);
	if (requestedAt < start) {
		return;
	}
	const row = await removalsOf(ctx, profile);
	if (!row) {
		await ctx.db.insert("piece_removals", {
			count: 1,
			day: key,
			emotionalProfileId: profile._id,
		});
		return;
	}
	await ctx.db.patch("piece_removals", row._id, {
		count: row.day === key ? row.count + 1 : 1,
		day: key,
	});
}

/**
 * Spends one of today's words checks; false once they're spent. A fixed
 * window the rate limiter keeps by name, inline (letters' `letterCheck` is
 * registered), keyed by the maker and their local day: a window steps a
 * flat period from where it first started, so one per day is what keeps the
 * reset at the maker's midnight across clock changes and a move to another
 * timezone. One row per maker per day they make something.
 */
export async function spendWordsCheck(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const day = await localDay(ctx, profile, now);
	const { ok } = await rateLimiter.limit(ctx, "pieceWordsCheck", {
		config: {
			kind: "fixed window",
			period: LONGEST_DAY_MS,
			rate: WORDS_CHECKS_PER_DAY,
			start: day.start,
		},
		key: `${profile._id}:${day.key}`,
	});
	return ok;
}

/**
 * Draft for me's a local day (#1000): each is a model call, and a lyrics
 * draft a words check too, all free, so they're capped like the checks.
 */
const DRAFTS_PER_DAY = 20;

/** Spends one of today's drafts; false once they're spent. As {@link spendWordsCheck}. */
export async function spendDraft(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const day = await localDay(ctx, profile, now);
	const { ok } = await rateLimiter.limit(ctx, "pieceDraft", {
		config: {
			kind: "fixed window",
			period: LONGEST_DAY_MS,
			rate: DRAFTS_PER_DAY,
			start: day.start,
		},
		key: `${profile._id}:${day.key}`,
	});
	return ok;
}
