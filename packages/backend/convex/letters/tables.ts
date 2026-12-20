import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	bandValidator,
	lateRiskValidator,
	letterAimValidator,
	letterStatusValidator,
	optInValidator,
	poolValidator,
	reportReasonValidator,
	senderSeenValidator,
} from "./validators";

export const lettersTables = {
	letter_blocks: defineTable({
		cause: v.union(v.literal("hide"), v.literal("report")),
		createdAt: v.number(),
		recipientProfileId: v.id("emotional_profiles"),
		senderProfileId: v.id("emotional_profiles"),
	})
		.index("by_pair", ["recipientProfileId", "senderProfileId"])
		.index("by_sender", ["senderProfileId"]),

	letter_profiles: defineTable({
		aim: v.optional(letterAimValidator),
		band: v.optional(bandValidator),
		emotionalProfileId: v.id("emotional_profiles"),
		language: v.optional(v.string()),
		lastReceivedAt: v.number(),
		lastSentDay: v.optional(v.string()),
		lateRisk: v.optional(lateRiskValidator),
		locale: v.optional(v.string()),
		metadataAt: v.optional(v.number()),
		optIn: v.optional(optInValidator),
		optInAt: v.optional(v.number()),
		pausedBy: v.optional(v.union(v.literal("strikes"), v.literal("admin"))),
		pausedUntil: v.optional(v.number()),
		pool: poolValidator,
		poolCheckAt: v.optional(v.number()),
		tiebreak: v.number(),
		unopenedLetterId: v.optional(v.id("letters")),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_pool_check", ["poolCheckAt"])
		.index("by_pool_aim", [
			"pool",
			"language",
			"aim",
			"band",
			"lastReceivedAt",
			"tiebreak",
		])
		.index("by_pool_band", [
			"pool",
			"language",
			"band",
			"lastReceivedAt",
			"tiebreak",
		])
		.index("by_paused_until", ["pausedUntil"]),

	letter_reviews: defineTable({
		createdAt: v.number(),
		decidedAt: v.optional(v.number()),
		decidedBy: v.optional(v.string()),
		kind: v.union(v.literal("held"), v.literal("report")),
		letterId: v.id("letters"),
		reason: v.optional(reportReasonValidator),
		reporterProfileId: v.optional(v.id("emotional_profiles")),
		senderProfileId: v.optional(v.id("emotional_profiles")),
		state: v.union(
			v.literal("open"),
			v.literal("confirmed"),
			v.literal("dismissed")
		),
	})
		.index("by_state_created", ["state", "createdAt"])
		.index("by_letter", ["letterId"])
		.index("by_reporter", ["reporterProfileId"])
		.index("by_sender", ["senderProfileId"])
		.index("by_decided", ["decidedAt"]),

	letter_stats: defineTable({
		invite: v.boolean(),
		updatedAt: v.number(),
	}),

	letter_strikes: defineTable({
		at: v.number(),
		cause: v.union(v.literal("held"), v.literal("report")),
		reviewId: v.id("letter_reviews"),
		senderProfileId: v.id("emotional_profiles"),
	})
		.index("by_sender_at", ["senderProfileId", "at"])
		.index("by_at", ["at"]),

	letters: defineTable({
		acknowledgedAt: v.optional(v.number()),
		aim: v.optional(letterAimValidator),
		checkedAt: v.optional(v.number()),
		createdAt: v.number(),
		heldLate: v.optional(v.boolean()),
		hiddenAt: v.optional(v.number()),
		language: v.string(),
		openedAt: v.optional(v.number()),
		receivedAt: v.optional(v.number()),
		recheckCount: v.optional(v.number()),
		recheckDueAt: v.optional(v.number()),
		recipientProfileId: v.optional(v.id("emotional_profiles")),
		reportedAt: v.optional(v.number()),
		senderProfileId: v.optional(v.id("emotional_profiles")),
		senderSeen: v.optional(senderSeenValidator),
		status: letterStatusValidator,
		text: v.string(),
		textHash: v.optional(v.string()),
		wipedSenderProfileId: v.optional(v.id("emotional_profiles")),
	})
		.index("by_sender_created", ["senderProfileId", "createdAt"])
		.index("by_sender_status", ["senderProfileId", "status"])
		.index("by_sender_hash", ["senderProfileId", "textHash"])
		.index("by_recipient_received", ["recipientProfileId", "receivedAt"])
		.index("by_status_checked", ["status", "checkedAt"])
		.index("by_received", ["receivedAt"])
		.index("by_wiped_sender", ["wipedSenderProfileId"]),
};
