import type { Doc } from "../_generated/dataModel";
import { startOfTodayUTC } from "./timeOfDay";

/** Today's vent minutes: how many are used, and how many the plan leaves. */
export function ventMinutes(
	profile: Pick<
		Doc<"emotional_profiles">,
		"ventDailyMinutesUsed" | "ventDailyResetAt"
	>,
	premium: boolean,
	now: number
): { left: number; resetAt: number; used: number } {
	const defaultCap = premium ? 8 : 2;
	const raw = Number(
		process.env[
			premium
				? "ELEVENLABS_DAILY_CAP_MINUTES_PLUS"
				: "ELEVENLABS_DAILY_CAP_MINUTES_FREE"
		] ?? defaultCap
	);
	const cap = Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : defaultCap;
	const today = startOfTodayUTC(new Date(now));
	const countedToday =
		profile.ventDailyResetAt && profile.ventDailyResetAt >= today
			? profile.ventDailyResetAt
			: null;
	const used = countedToday ? (profile.ventDailyMinutesUsed ?? 0) : 0;
	return { left: cap - used, resetAt: countedToday ?? today, used };
}
