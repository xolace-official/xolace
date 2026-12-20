import { v } from "convex/values";
import { internalQuery, mutation, query } from "./_generated/server";
import {
	capSelections,
	findIntake,
	finishOnboarding,
	requireDisplayName,
	seriesAnswers,
} from "./intake/save";
import { reflectionRank } from "./lib/aggregates";
import { requireAuth } from "./lib/auth";
import { INTAKE_VERSION, intakeAnswerValidators } from "./lib/validators";

/**
 * Writes the `intake_responses` row, `preferences.displayName` (Q1), and
 * `emotional_profiles.onboardingComplete = true` in ONE transaction.
 * Idempotent: a retry after a flaky network overwrites the existing row rather
 * than failing or duplicating.
 */
export const complete = mutation({
	args: {
		/** Q1. Written to the existing `preferences.displayName`, max 30 chars. */
		displayName: v.string(),
		...intakeAnswerValidators,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const displayName = requireDisplayName(args.displayName);
		capSelections("weighingOn", args.weighingOn);
		capSelections("copingStyle", args.copingStyle);

		const series = seriesAnswers(args);

		const answers = {
			acquisitionSource: args.acquisitionSource,
			ageBracket: args.ageBracket,
			completedAt: Date.now(),
			copingStyle: args.copingStyle,
			disclosureStyle: args.disclosureStyle,
			emotionAwareness: args.emotionAwareness,
			emotionalProfileId: profile._id,
			intakeVersion: INTAKE_VERSION,
			intent: args.intent,
			...series,
			supportFrequency: args.supportFrequency,
			weighingOn: args.weighingOn,
		};

		const existing = await findIntake(ctx, profile._id);
		if (existing) {
			await ctx.db.replace("intake_responses", existing._id, answers);
		} else {
			await ctx.db.insert("intake_responses", answers);
		}

		await finishOnboarding(ctx, profile._id, displayName);

		return null;
	},
	returns: v.null(),
});

const MOOD_WINDOW = 250;

const MIN_RATED = 25;

/**
 * `campers` is the population of the `reflectionRank` aggregate — every
 * emotional profile. `lighterPercent` is the share of the last {@link
 * MOOD_WINDOW} sessions *that recorded a post-session mood* which recorded
 * "lighter"; null until there are enough of them to mean anything.
 */
export const campfireStats = query({
	args: {},
	handler: async (ctx) => {
		await requireAuth(ctx);

		const campers = await reflectionRank.count(ctx);

		const recent = await ctx.db
			.query("sessions")
			.withIndex("by_date")
			.order("desc")
			.take(MOOD_WINDOW);

		const rated = recent.filter((s) => s.postSessionMood !== undefined);
		const lighter = rated.filter((s) => s.postSessionMood === "lighter").length;

		return {
			campers,
			lighterPercent:
				rated.length >= MIN_RATED
					? Math.round((lighter / rated.length) * 100)
					: null,
		};
	},
	returns: v.object({
		campers: v.number(),
		lighterPercent: v.union(v.number(), v.null()),
	}),
});

export const storageUrls = internalQuery({
	args: { storageIds: v.array(v.id("_storage")) },
	handler: async (ctx, args) =>
		Promise.all(args.storageIds.map((id) => ctx.storage.getUrl(id))),
	returns: v.array(v.union(v.string(), v.null())),
});
