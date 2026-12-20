import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { rateLimiter } from "../lib/rateLimits";
import { dayStartMs, localDayKey } from "../streaks/activityLog";
import { profileTimezone } from "../streaks/state";

export const PIECES_PER_DAY = 10;
const WORDS_CHECKS_PER_DAY = 30;
const LONGEST_DAY_MS = 25 * 60 * 60 * 1000;
const DAY_ROWS_MAX = 100;

async function localDay(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const timezone = await profileTimezone(ctx, profile);
	const key = localDayKey(now, timezone);
	return { key, start: dayStartMs(key, timezone) };
}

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

const DRAFTS_PER_DAY = 20;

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
