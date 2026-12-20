import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

export const RETENTION_TIERS = ["6_months", "1_year"] as const;
export type RetentionTier = (typeof RETENTION_TIERS)[number];

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DAYS_IN_YEAR = 365;
const DAYS_IN_MONTH = 30;
const MONTHS_IN_HALF_YEAR = 6;

const RETENTION_MS: Record<RetentionTier, number> = {
	"1_year": DAYS_IN_YEAR * DAY_MS,
	"6_months": MONTHS_IN_HALF_YEAR * DAYS_IN_MONTH * DAY_MS,
};

export function retentionCutoff(tier: RetentionTier, now: number): number {
	return now - RETENTION_MS[tier];
}

const PROD_RUN_INTERVAL_HOURS = 24;
const DEV_RUN_INTERVAL_HOURS = 72;

export function retentionRunIntervalHours(isProd: boolean): number {
	return isProd ? PROD_RUN_INTERVAL_HOURS : DEV_RUN_INTERVAL_HOURS;
}

export function nextRunCutoff(tier: RetentionTier, now: number): number {
	const isProd = process.env.CONVEX_ENV === "production";
	return retentionCutoff(
		tier,
		now + retentionRunIntervalHours(isProd) * HOUR_MS
	);
}

export function sessionsBefore(
	db: QueryCtx["db"],
	emotionalProfileId: Id<"emotional_profiles">,
	cutoff: number
) {
	return db
		.query("sessions")
		.withIndex("by_profile_time", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).lt("createdAt", cutoff)
		);
}
