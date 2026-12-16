import { v } from "convex/values";
import { query } from "./_generated/server";
import { lastGiftOffer } from "./gifts/offer";
import { requireAuth } from "./lib/auth";
import { safeguardActiveOn } from "./lib/offerSafeguard";
import {
	gapObservation,
	milestoneObservation,
	patternObservation,
} from "./lib/plusOfferObservations";
import { hasPremium } from "./lib/premium";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { streakState } from "./streaks/state";

/** A week of metadata is what the observation line is allowed to speak about. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Bounded scans: one user's own recent rows, never a table walk. */
const RECENT_SESSIONS = 10;
const RECENT_METADATA = 30;

/**
 * Everything the three proactive-offer call sites need to ask
 * `choosePlusOffer` a question — in one reactive read, so session end, the
 * mirror-landed beat and the profile insight all decide off the same facts.
 *
 * Server-side because every condition here is already known server-side: the
 * counts on the profile, the gap between the last two completed sessions, and
 * the recurrence in `emotional_metadata` that the words teaser is already
 * aggregated from. No model call is made for any of it (Cognition Layer
 * Constitution Rule) — a "pattern" here is arithmetic over a closed tag set.
 */
export const offerContext = query({
	args: {
		// The client's clock, by the hour and its local midnight: the week of
		// patterns, the streak and the cadence's cooldowns count from it.
		// Builds before it omit it.
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		// A subscriber has nothing to be offered. Returning early also keeps the
		// scans below off the hot path for the users least likely to need them.
		if (await hasPremium(ctx, profile)) {
			return null;
		}

		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		const recent = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.take(RECENT_SESSIONS);

		const latest = recent[0];
		const safeguardActive = safeguardActiveOn(latest);

		// The gap belongs to the session that just closed, so it is measured
		// between the two most recent *completed* sessions — `lastSessionAt` on the
		// profile has already been moved forward by the one we are closing.
		const completed = recent.filter((s) => s.state === "completed");
		const gapMs =
			completed.length >= 2
				? (completed[0].completedAt ?? completed[0].createdAt) -
					(completed[1].completedAt ?? completed[1].createdAt)
				: null;

		const now = clientNow(args.now);
		const weekMetadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_createdAt", (q) =>
				q.eq("emotionalProfileId", profile._id).gte("createdAt", now - WEEK_MS)
			)
			.order("desc")
			.take(RECENT_METADATA);

		return {
			/** Completed sessions. 0 while the user's first one is still in flight. */
			completedCount: profile.sessionCount,
			firstSession: profile.sessionCount === 1,
			gapObservation: gapMs === null ? null : gapObservation(gapMs),
			/**
			 * The session a gift offer last showed in (#1035): the two offers
			 * share one budget, at most one per session and never two sessions
			 * in a row.
			 */
			giftOfferSessionId:
				(await lastGiftOffer(ctx, profile._id))?.sessionId ?? null,
			milestoneObservation: milestoneObservation({
				sessionCount: profile.sessionCount,
				streak: (await streakState(ctx, profile, now)).streak,
			}),
			/**
			 * The time it was read at (the client's `now`), so the client can run
			 * the cadence maths without reaching for a clock mid-render.
			 */
			now,
			patternObservation: patternObservation(
				weekMetadata.map((m) => [...m.userLanguageTags, ...m.thematicTags])
			),
			/** Feeds the "never two sessions in a row" rule. */
			previousSessionId: recent[1]?._id ?? null,
			registerComplaint: prefs?.registerComplaint === true,
			safeguardActive,
			/** Whatever session is in play — the active one mid-flow, the one that just closed at session end. */
			sessionId: latest?._id ?? null,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			completedCount: v.number(),
			firstSession: v.boolean(),
			gapObservation: v.union(v.string(), v.null()),
			giftOfferSessionId: v.optional(v.union(v.id("sessions"), v.null())),
			milestoneObservation: v.union(v.string(), v.null()),
			now: v.number(),
			patternObservation: v.union(v.string(), v.null()),
			previousSessionId: v.union(v.id("sessions"), v.null()),
			registerComplaint: v.boolean(),
			safeguardActive: v.boolean(),
			sessionId: v.union(v.id("sessions"), v.null()),
		})
	),
});
