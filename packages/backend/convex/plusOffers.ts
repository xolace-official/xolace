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

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const RECENT_SESSIONS = 10;
const RECENT_METADATA = 30;

/**
 * Everything the three proactive-offer call sites need to ask `choosePlusOffer`
 * a question — in one reactive read.
 */
export const offerContext = query({
	args: {
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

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

		const [latest] = recent;
		const safeguardActive = safeguardActiveOn(latest);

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
			completedCount: profile.sessionCount,
			firstSession: profile.sessionCount === 1,
			gapObservation: gapMs === null ? null : gapObservation(gapMs),
			giftOfferSessionId:
				(await lastGiftOffer(ctx, profile._id))?.sessionId ?? null,
			milestoneObservation: milestoneObservation({
				sessionCount: profile.sessionCount,
				streak: (await streakState(ctx, profile, now)).streak,
			}),
			now,
			patternObservation: patternObservation(
				weekMetadata.map((m) => [...m.userLanguageTags, ...m.thematicTags])
			),
			previousSessionId: recent[1]?._id ?? null,
			registerComplaint: prefs?.registerComplaint === true,
			safeguardActive,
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
