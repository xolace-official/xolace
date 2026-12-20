import { defineTable } from "convex/server";
import { v } from "convex/values";
import { giftOfferMomentValidator } from "./offerSeasons";

export const giftsTables = {
	gift_offers: defineTable({
		dismissedAt: v.optional(v.number()),
		moment: giftOfferMomentValidator,
		openedAt: v.optional(v.number()),
		profileId: v.id("emotional_profiles"),
		seasonKey: v.optional(v.string()),
		sessionId: v.optional(v.id("sessions")),
		shownAt: v.number(),
	}).index("by_profileId_and_shownAt", ["profileId", "shownAt"]),

	gift_signature_checks: defineTable({
		checkedAt: v.number(),
		expiresAt: v.number(),
		hash: v.string(),
		profileId: v.id("emotional_profiles"),
	}).index("by_profileId_and_hash", ["profileId", "hash"]),

	gifts: defineTable({
		cancelledAt: v.optional(v.number()),
		cancelledBy: v.optional(v.string()),
		claimedAt: v.optional(v.number()),
		claimerProfileId: v.optional(v.id("emotional_profiles")),
		code: v.string(),
		createdAt: v.number(),
		credits: v.optional(v.number()),
		eventId: v.optional(v.string()),
		giverProfileId: v.optional(v.id("emotional_profiles")),
		kind: v.union(v.literal("credits"), v.literal("plus_month")),
		name: v.optional(v.string()),
		note: v.optional(v.string()),
		plusGrant: v.optional(
			v.union(
				v.object({
					attempts: v.number(),
					endsAt: v.number(),
					nextTryAt: v.number(),
					state: v.union(
						v.literal("trying"),
						v.literal("granted"),
						v.literal("stopped"),
						v.literal("revoking")
					),
					wasGranted: v.optional(v.boolean()),
				}),
				v.object({
					endsAt: v.optional(v.number()),
					state: v.literal("waiting"),
				}),
				v.object({
					endsAt: v.optional(v.number()),
					state: v.literal("refunded"),
					wasGranted: v.optional(v.boolean()),
				}),
				v.object({
					endsAt: v.optional(v.number()),
					state: v.literal("forfeited"),
				})
			)
		),
		productId: v.string(),
		refundedAt: v.optional(v.number()),
		source: v.union(v.literal("webhook"), v.literal("app")),
		status: v.union(
			v.literal("unclaimed"),
			v.literal("claimed"),
			v.literal("cancelled"),
			v.literal("refunded")
		),
		transactionId: v.string(),
	})
		.index("by_code", ["code"])
		.index("by_transactionId", ["transactionId"])
		// eslint-disable-next-line @convex-dev/no-duplicate-indexes
		.index("by_giverProfileId", ["giverProfileId"])
		.index("by_giverProfileId_and_refundedAt", ["giverProfileId", "refundedAt"])
		// eslint-disable-next-line @convex-dev/no-duplicate-indexes
		.index("by_claimerProfileId", ["claimerProfileId"])
		.index("by_plusGrantState", ["plusGrant.state"])
		.index("by_claimer_and_plusGrant", [
			"claimerProfileId",
			"plusGrant.state",
			"plusGrant.endsAt",
		])
		.index("by_claimer_and_plusGrant_claimedAt", [
			"claimerProfileId",
			"plusGrant.state",
			"claimedAt",
		]),
};
