import { defineTable } from "convex/server";
import { v } from "convex/values";

export const creditsTables = {
	credit_goodwill_grants: defineTable({
		adminClerkUserId: v.string(),
		createdAt: v.number(),
		credits: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		reason: v.string(),
		requestId: v.string(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_requestId", ["requestId"]),

	credit_holds: defineTable({
		chargeId: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		kind: v.literal("piece"),
		purchasedChargeId: v.optional(v.string()),
		purchasedReserved: v.optional(v.number()),
		reserved: v.number(),
		startedAt: v.number(),
		subject: v.string(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_kind_and_subject", ["kind", "subject"])
		.index("by_kind_and_startedAt", ["kind", "startedAt"]),

	credit_pack_events: defineTable({
		eventId: v.string(),
		outcome: v.union(
			v.literal("granted"),
			v.literal("already_granted"),
			v.literal("not_grantable")
		),
		receivedAt: v.number(),
	}).index("by_eventId", ["eventId"]),

	credit_pack_grants: defineTable({
		credits: v.number(),
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		eventId: v.optional(v.string()),
		grantedAt: v.number(),
		productId: v.string(),
		source: v.union(v.literal("webhook"), v.literal("claim")),
		transactionId: v.string(),
	})
		.index("by_transactionId", ["transactionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	credit_pack_refunds: defineTable({
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		eventId: v.string(),
		giftId: v.optional(v.id("gifts")),
		owed: v.optional(v.number()),
		productId: v.string(),
		refundedAt: v.number(),
		requested: v.number(),
		takenBack: v.number(),
		transactionId: v.string(),
	})
		.index("by_transactionId", ["transactionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_emotionalProfileId_and_giftId", ["emotionalProfileId", "giftId"])
		.index("by_emotionalProfileId_owed", ["emotionalProfileId", "owed"]),

	talk_charges: defineTable({
		chargeId: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		endedAt: v.optional(v.number()),
		purchasedChargeId: v.optional(v.string()),
		purchasedReserved: v.optional(v.number()),
		reserved: v.number(),
		sessionId: v.id("sessions"),
		startedAt: v.number(),
		talkKey: v.optional(v.string()),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_sessionId", ["sessionId"])
		.index("by_startedAt", ["startedAt"]),

	talk_usage_months: defineTable({
		month: v.string(),
		seconds: v.number(),
		shard: v.number(),
		talks: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
		unchargedTalks: v.number(),
		unreportedTalks: v.optional(v.number()),
	}).index("by_month_and_tier_and_shard", ["month", "tier", "shard"]),
};
