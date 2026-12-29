import { defineTable } from "convex/server";
import { v } from "convex/values";
import { domainValidator } from "../lib/validators";

export const usersTables = {
	clerk_user_deletions: defineTable({
		claimedAt: v.optional(v.number()),
		lastAttemptAt: v.number(),
		tokenIdentifier: v.string(),
	})
		.index("by_last_attempt", ["lastAttemptAt"])
		.index("by_token", ["tokenIdentifier"]),

	emotional_profiles: defineTable({
		achievementPushCheck: v.optional(v.id("_scheduled_functions")),
		achievementsBackfilledAt: v.optional(v.number()),
		averageSessionDuration: v.optional(v.number()),
		brokenStreak: v.optional(
			v.object({ lastCoveredDay: v.string(), streak: v.number() })
		),

		createdAt: v.number(),
		creditPackRefundsFlaggedAt: v.optional(v.number()),
		creditsMonthOf: v.optional(v.string()),

		currentSemanticProfileId: v.optional(v.id("semantic_profiles")),

		currentStreak: v.number(),

		dataWipeInProgress: v.optional(v.boolean()),
		daysShowedUp: v.optional(v.number()),
		dictationDailyResetAt: v.optional(v.number()),

		dictationDailySecondsUsed: v.optional(v.number()),

		dominantEmotionTags: v.array(v.string()),
		erasedAt: v.optional(v.number()),

		firstSessionAt: v.optional(v.number()),
		freezeAckedDay: v.optional(v.string()),

		frequentWords: v.optional(
			v.array(v.object({ count: v.number(), word: v.string() }))
		),

		insightsRunAt: v.optional(v.number()),

		lastConsolidationAt: v.optional(v.number()),

		lastSessionAt: v.optional(v.number()),
		lastShowedUpDay: v.optional(v.string()),
		lastTelegramCrisisAt: v.optional(v.number()),

		longestStreak: v.optional(v.number()),
		onboardingComplete: v.boolean(),

		pendingKindlingSessionId: v.optional(v.id("sessions")),

		savedQuoteCount: v.optional(v.number()),

		sessionCount: v.number(),

		sparkBalance: v.optional(v.number()),
		sparksEarned: v.optional(v.number()),

		streakFreezes: v.optional(v.number()),
		streakRevivedDay: v.optional(v.string()),

		streakSavers: v.optional(v.number()),
		/**
		 * @deprecated Weekly talk time's marker (#596), unused since credits
		 * refill monthly (#966); `creditsMonthOf` replaced it.
		 */
		// DEPRECATED(remove-after: data): nothing reads or writes it; drop once no row carries it (DEPRECATIONS.md).
		talkWeekOf: v.optional(v.string()),

		typicalUsagePattern: v.optional(
			v.object({
				dayOfWeek: v.number(),
				hourOfDay: v.number(),
			})
		),

		unlockedDomains: v.optional(
			v.array(v.object({ at: v.number(), domain: domainValidator }))
		),
		updatedAt: v.number(),

		ventDailyMinutesUsed: v.optional(v.number()),
		ventDailyResetAt: v.optional(v.number()),
	}).index("by_creditPackRefundsFlaggedAt", ["creditPackRefundsFlaggedAt"]),

	users: defineTable({
		accountStatus: v.union(
			v.literal("active"),
			v.literal("suspended"),
			v.literal("deleted"),
			v.literal("purging")
		),
		authProvider: v.union(
			v.literal("apple"),
			v.literal("google"),
			v.literal("email")
		),

		authProviderAccountId: v.string(),

		createdAt: v.number(),

		deletionRequestedAt: v.optional(v.number()),

		emotionalProfileId: v.id("emotional_profiles"),

		isXolacer: v.optional(v.boolean()),

		tokenIdentifier: v.string(),
		updatedAt: v.number(),
	})
		.index("by_auth_provider", ["authProvider", "authProviderAccountId"])

		.index("by_token", ["tokenIdentifier"])

		.index("by_deletion", ["accountStatus", "deletionRequestedAt"])

		.index("by_accountStatus_and_updatedAt", ["accountStatus", "updatedAt"])

		.index("by_emotional_profile", ["emotionalProfileId"]),
};
