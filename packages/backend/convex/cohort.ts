import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireAuth } from "./lib/auth";
import {
	cohortEmotionValidator,
	deriveCohortCardState,
	isCohortEmotion,
	isCohortMatch,
	WEEK_MS,
	weekStartUtc,
} from "./lib/cohortCard";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { isUnread } from "./lib/understandingVocab";

const HIDDEN = { status: "hidden" as const };

const OWN_WEEK_SCAN_CAP = 500;

/**
 * The Discovery cohort card's only read: how many OTHER campers carried the
 * same emotion the viewer last carried, over the most recently closed calendar
 * week.
 *
 * Three shapes:
 * hidden — no classified session of the viewer's own to key the cohort on
 * warming — below the floor, or no fresh week to read
 * count — a real number of real other people
 */
export const getWeeklyCohortCard = query({
	args: {
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const latest = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_createdAt", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.first();

		if (!latest || isUnread(latest)) {
			return HIDDEN;
		}

		const emotion = latest.primaryEmotion;
		if (!isCohortEmotion(emotion)) {
			return HIDDEN;
		}

		const weekStart = weekStartUtc(clientNow(args.now)) - WEEK_MS;
		const week = await ctx.db
			.query("cohort_weekly_counts")
			.withIndex("by_weekStart", (q) => q.eq("weekStart", weekStart))
			.unique();

		const total = week ? (week.counts[emotion] ?? 0) : 0;

		let countedSelf = false;
		let scanned = 0;
		for await (const row of ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_createdAt", (q) =>
				q
					.eq("emotionalProfileId", profile._id)
					.gte("createdAt", weekStart)
					.lt("createdAt", weekStart + WEEK_MS)
			)
			.order("desc")) {
			if (isCohortMatch(row, emotion)) {
				countedSelf = true;
				break;
			}
			scanned += 1;
			if (scanned >= OWN_WEEK_SCAN_CAP) {
				break;
			}
		}

		const others = Math.max(total - (countedSelf ? 1 : 0), 0);

		const state = deriveCohortCardState(others);
		if (state.type === "warming") {
			return { emotion, status: "warming" as const };
		}

		return {
			count: state.value,
			emotion,
			status: "count" as const,
			weekStart,
		};
	},
	returns: v.union(
		v.object({ status: v.literal("hidden") }),
		v.object({ emotion: cohortEmotionValidator, status: v.literal("warming") }),
		v.object({
			count: v.number(),
			emotion: cohortEmotionValidator,
			status: v.literal("count"),
			weekStart: v.number(),
		})
	),
});
