import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { safeguardActiveOn } from "../lib/offerSafeguard";

const DAY_MS = 24 * 60 * 60 * 1000;
const ANSWERS_READ = 20;

const LIGHTER = new Set<string | undefined>(["lighter", "processed"]);

/**
 * Whether today's check-in was a lighter one (#1191): the newest follow-up
 * they answered since `todayStartsAt` (their midnight, from the phone) reads
 * lighter, and nothing else today says it's a hard day. No check-in today, a
 * heavier one, a session that ended heavier or a safeguard that's on all
 * answer false, so sharing a kit is never brought up then.
 */
export async function lighterToday(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	{ now, todayStartsAt }: { now: number; todayStartsAt: number }
): Promise<boolean> {
	const from = Math.max(todayStartsAt, now - DAY_MS);
	const latestSession = await ctx.db
		.query("sessions")
		.withIndex("by_profile_time", (q) => q.eq("emotionalProfileId", profileId))
		.order("desc")
		.first();
	if (
		safeguardActiveOn(latestSession ?? undefined) ||
		(latestSession &&
			latestSession.createdAt >= from &&
			latestSession.postSessionMood === "heavier")
	) {
		return false;
	}
	const answered = (
		await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_resolvedAt", (q) =>
				q.eq("emotionalProfileId", profileId).gte("resolvedAt", from)
			)
			.order("desc")
			.take(ANSWERS_READ)
	).filter(
		(card) =>
			card.status === "resolved" &&
			card.userResponse !== undefined &&
			card.userResponse !== "dismissed"
	);
	const hard = answered.some(
		(card) =>
			card.userResponse === "heavier" ||
			card.tier === "acute" ||
			card.escalationDerived
	);
	return !hard && LIGHTER.has(answered[0]?.userResponse);
}
