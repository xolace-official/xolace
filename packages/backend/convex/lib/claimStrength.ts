import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { localDay } from "../ai/context";
import { type ClaimStrength, routeClaimStrength } from "../ai/routing";
import { MAX_TURNS } from "../sessionTurns";

export async function deriveClaimStrength(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	now: number
): Promise<ClaimStrength | null> {
	const metadata = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.unique();
	if (!metadata) {
		return null;
	}

	const turns = await ctx.db
		.query("session_turns")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.take(MAX_TURNS + 1);

	const gapNamedThisSession = session.gapNamed === true;

	let profileReachedToday = false;
	if (!gapNamedThisSession) {
		const [preferences, reachedSessions] = await Promise.all([
			ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", session.emotionalProfileId)
				)
				.unique(),
			ctx.db
				.query("sessions")
				.withIndex("by_profile_gapNamed", (q) =>
					q
						.eq("emotionalProfileId", session.emotionalProfileId)
						.eq("gapNamed", true)
				)
				.order("desc")
				.take(2),
		]);
		const timezone = preferences?.notifications.timezone;
		const today = localDay(now, timezone);
		profileReachedToday = reachedSessions.some(
			(s) => s._id !== session._id && localDay(s.createdAt, timezone) === today
		);
	}

	return routeClaimStrength({
		atCap: turns.length >= MAX_TURNS,
		confidence: metadata.primaryEmotionConfidence,
		entryType: session.entryType ?? "open_prompt",
		episodicScore: metadata.episodicScore,
		episodicTopScore: metadata.episodicTopScore,
		gapNamedThisSession,
		isEscalation: session.escalationTriggered === true,
		profileReachedToday,
		specificity: metadata.specificity,
		userFeedback: turns.at(-1)?.userFeedback,
	});
}
