/**
 * Talk usage per UTC month and tier (#971), for admin's usage view: how
 * many talks settled, how many seconds they ran, and how many were under
 * the free minimum. Added to as each talk settles
 * (`credits.settleHold`), so reading a month never scans a ledger. A talk
 * the sweep releases (its use never reported) isn't in those: how long it
 * ran is unknown. If it had connected, the provider billed it, so it is
 * counted apart as unreported (`recordUnreportedTalk`), to show how much
 * the estimate misses. Counts start when this shipped; earlier months read
 * as zero.
 *
 * The tier is the person's when the talk settled (or was swept). Months are UTC calendar
 * months, not the person's local one: one month boundary for everyone,
 * the way the provider bills. Never per person: only totals per shard.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getTier, type PremiumTier } from "../lib/premium";

/**
 * Rows per month and tier. Every settle writes one, so a single row would
 * make concurrent settles conflict; a profile always lands in the same one.
 */
const USAGE_SHARDS = 8;
/** "YYYY-MM" is the first 7 characters of an ISO date. */
const MONTH_KEY_LENGTH = 7;

/** The UTC month ("YYYY-MM") `ms` falls in. */
export const utcMonth = (ms: number) =>
	new Date(ms).toISOString().slice(0, MONTH_KEY_LENGTH);

/** `count` UTC months ending with `now`'s, newest first. */
export function monthsBack(now: number, count: number): string[] {
	const at = new Date(now);
	return Array.from({ length: count }, (_, i) =>
		utcMonth(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - i, 1))
	);
}

function shardOf(profileId: Id<"emotional_profiles">) {
	let hash = 0;
	for (const char of profileId) {
		hash = (hash + (char.codePointAt(0) ?? 0)) % USAGE_SHARDS;
	}
	return hash;
}

interface UsageCounts {
	seconds: number;
	talks: number;
	unchargedTalks: number;
	unreportedTalks: number;
}

/** Adds `counts` to the profile's shard of `at`'s UTC month and its tier now. */
async function addUsage(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	at: number,
	counts: UsageCounts
) {
	const month = utcMonth(at);
	const { tier } = await getTier(ctx, profile);
	const shard = shardOf(profile._id);
	const row = await ctx.db
		.query("talk_usage_months")
		.withIndex("by_month_and_tier_and_shard", (q) =>
			q.eq("month", month).eq("tier", tier).eq("shard", shard)
		)
		.unique();
	// Left absent while zero, as on rows from before it existed.
	const unreported = (row?.unreportedTalks ?? 0) + counts.unreportedTalks;
	const next = {
		seconds: (row?.seconds ?? 0) + counts.seconds,
		talks: (row?.talks ?? 0) + counts.talks,
		unchargedTalks: (row?.unchargedTalks ?? 0) + counts.unchargedTalks,
		...(unreported > 0 && { unreportedTalks: unreported }),
	};
	if (row) {
		await ctx.db.patch("talk_usage_months", row._id, next);
		return;
	}
	await ctx.db.insert("talk_usage_months", { ...next, month, shard, tier });
}

/**
 * Counts one settled talk that ran `seconds` in `now`'s UTC month and the
 * person's tier now; `charged` is false under the free minimum.
 */
export async function recordTalkUsage(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	{ charged, now, seconds }: { charged: boolean; now: number; seconds: number }
) {
	await addUsage(ctx, profile, now, {
		seconds,
		talks: 1,
		unchargedTalks: charged ? 0 : 1,
		unreportedTalks: 0,
	});
}

/**
 * Counts one connected talk whose end was never reported, in the UTC month
 * it started (`startedAt`) and the person's tier now. No seconds: nobody
 * told us how long it ran.
 */
export async function recordUnreportedTalk(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	startedAt: number
) {
	await addUsage(ctx, profile, startedAt, {
		seconds: 0,
		talks: 0,
		unchargedTalks: 0,
		unreportedTalks: 1,
	});
}

export interface MonthUsage {
	month: string;
	seconds: number;
	talks: number;
	tier: PremiumTier;
	unchargedTalks: number;
	unreportedTalks: number;
}

/**
 * Usage for each of `months` (newest first), free then Plus for each, zero
 * where nothing settled. One indexed range read.
 */
export async function usageFor(
	ctx: QueryCtx,
	months: string[]
): Promise<MonthUsage[]> {
	const oldest = months.at(-1);
	if (oldest === undefined) {
		return [];
	}
	const rows = await ctx.db
		.query("talk_usage_months")
		.withIndex("by_month_and_tier_and_shard", (q) => q.gte("month", oldest))
		.take(months.length * 2 * USAGE_SHARDS);
	const tiers: PremiumTier[] = ["free", "plus"];
	return months.flatMap((month) =>
		tiers.map((tier) => {
			const usage = {
				month,
				seconds: 0,
				talks: 0,
				tier,
				unchargedTalks: 0,
				unreportedTalks: 0,
			};
			for (const row of rows) {
				if (row.month === month && row.tier === tier) {
					usage.unchargedTalks += row.unchargedTalks;
					usage.unreportedTalks += row.unreportedTalks ?? 0;
					usage.seconds += row.seconds;
					usage.talks += row.talks;
				}
			}
			return usage;
		})
	);
}
