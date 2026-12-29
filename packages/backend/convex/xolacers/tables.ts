import { defineTable } from "convex/server";
import { v } from "convex/values";
import { specialtyValidator } from "../lib/specialties";
import {
	chatModerationCategoryValidator,
	conversationRoleValidator,
	safeguardLevelValidator,
} from "../lib/validators";

export const xolacersTables = {
	chat_moderation_events: defineTable({
		categories: v.array(chatModerationCategoryValidator),
		confidence: v.number(),
		conversationId: v.id("xolacer_conversations"),
		createdAt: v.number(),
		level: safeguardLevelValidator,
		modelVersion: v.string(),
		senderRole: conversationRoleValidator,
		streamMessageId: v.string(),
	})
		.index("by_conversation", ["conversationId"])
		.index("by_messageId", ["streamMessageId"]),

	conversation_ratings: defineTable({
		conversationId: v.id("xolacer_conversations"),
		/**
		 * What the Xolacer's public totals hold of it, once that isn't `rating`: what the seeker gave
		 * before the Xolacer blocked them, or null for nothing (`xolacers/ratings.ts`).
		 */
		countedRating: v.optional(v.union(v.null(), v.number())),
		createdAt: v.number(),
		raterProfileId: v.id("emotional_profiles"),
		rating: v.number(),
		updatedAt: v.number(),
		xolacerProfileId: v.id("emotional_profiles"),
	})
		.index("by_conversation", ["conversationId"])
		.index("by_rater", ["raterProfileId"])
		.index("by_xolacer", ["xolacerProfileId"]),

	// One row per Stream event we have already counted, keyed by the stable
	// `X-Webhook-Id` header Stream reuses across retries of the same event.
	stream_webhook_events: defineTable({
		webhookId: v.string(),
	}).index("by_webhookId", ["webhookId"]),

	xolace_channel_cache: defineTable({
		lastNotifiedAt: v.optional(v.number()),
		senderId: v.string(),
		sentAt: v.number(),
		text: v.string(),
	}),

	xolacer_conversations: defineTable({
		acceptedAt: v.optional(v.number()),
		/** When a phone first showed the seeker `unseenAnswer`, which leaves a day later. */
		answerShownAt: v.optional(v.number()),

		archivedByUserAt: v.optional(v.number()),
		archivedByXolacerAt: v.optional(v.number()),

		/**
		 * Who blocked the other, on a `blocked` one that has a `conversationId`. Absent on one
		 * blocked before it had one: a block both ways, and `chat_blocks` says who made it, if anyone
		 * recorded that.
		 */
		blockedByProfileId: v.optional(v.id("emotional_profiles")),
		camperTag: v.optional(v.string()),
		closedReason: v.optional(
			v.union(
				v.literal("declined"),
				v.literal("expired"),
				v.literal("blocked"),
				v.literal("xolacer_left"),
				v.literal("account_deleted")
			)
		),
		/** The chat's conversation in the core, from its first accept (ADR 0015). */
		conversationId: v.optional(v.id("chat_conversations")),
		declinedAt: v.optional(v.number()),

		deletedByUser: v.optional(v.boolean()),
		deletedByXolacer: v.optional(v.boolean()),
		/** While what a deleted account left here, or all of it, is being erased (`accountDeletion.ts`). */
		erasingSince: v.optional(v.number()),
		lastMessageAt: v.optional(v.number()),
		// DEPRECATED(remove-after: no live rows carry it): the row-wide stamp the
		// two fields above replaced. Nothing reads or writes it; kept only so rows
		// written before the split still validate. A stale value is harmless — the
		// window it described was two minutes long.
		lastMessageNotifiedAt: v.optional(v.number()),
		lastNotifiedUserAt: v.optional(v.number()),
		lastNotifiedXolacerAt: v.optional(v.number()),
		messageCount: v.optional(v.number()),

		origin: v.optional(v.union(v.literal("suggestion"), v.literal("direct"))),
		/** When the rating sheet rose for the seeker, which it does once. */
		ratingAskedAt: v.optional(v.number()),
		/** When a request waiting now lapses. Absent on one from before this field, and once answered. */
		requestExpiresAt: v.optional(v.number()),

		requestedAt: v.number(),

		restingReason: v.optional(v.union(v.literal("manual"), v.literal("quiet"))),

		status: v.union(
			v.literal("requested"),
			v.literal("open"),
			v.literal("resting"),
			v.literal("closed")
		),

		streamChannelId: v.optional(v.string()),
		/** What became of the seeker's last request, while Chat v1 was on, until they have seen it. */
		unseenAnswer: v.optional(
			v.union(v.literal("declined"), v.literal("expired"))
		),
		/** When the deletion of the seeker's account came to this chat, which the Xolacer keeps. */
		userDeletedAt: v.optional(v.number()),
		userProfileId: v.id("emotional_profiles"),
		/** Beside `erasingSince`: a block on Stream had ended the chat, to both, before the deletion. */
		wasOver: v.optional(v.boolean()),
		/** When the deletion of the Xolacer's account came to it, which the seeker keeps. */
		xolacerDeletedAt: v.optional(v.number()),
		xolacerProfileId: v.id("emotional_profiles"),
	})
		.index("by_conversation", ["conversationId"])
		.index("by_erasingSince", ["erasingSince"])
		.index("by_user_and_closedReason", ["userProfileId", "closedReason"])
		.index("by_user_and_status", ["userProfileId", "status"])
		.index("by_xolacer_and_closedReason", ["xolacerProfileId", "closedReason"])
		.index("by_xolacer_and_status", ["xolacerProfileId", "status"])
		.index("by_xolacer_and_status_and_requestExpiresAt", [
			"xolacerProfileId",
			"status",
			"requestExpiresAt",
		])
		.index("by_user_and_unseenAnswer", ["userProfileId", "unseenAnswer"])
		.index("by_user_userDeletedAt_and_conversation", [
			"userProfileId",
			"userDeletedAt",
			"conversationId",
		])
		.index("by_xolacer_xolacerDeletedAt_and_conversation", [
			"xolacerProfileId",
			"xolacerDeletedAt",
			"conversationId",
		])
		.index("by_user_and_xolacer", ["userProfileId", "xolacerProfileId"])
		.index("by_status_and_lastMessageAt", ["status", "lastMessageAt"])
		.index("by_status_and_requestExpiresAt", ["status", "requestExpiresAt"]),

	xolacer_profiles: defineTable({
		active: v.boolean(),
		bio: v.optional(v.string()),

		complete: v.boolean(),

		createdAt: v.number(),

		displayName: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		/**
		 * Two seekers reported them, and staff have yet to look (`xolacers/pause.ts`). They are told
		 * nothing of it.
		 */
		moderationPausedAt: v.optional(v.number()),
		/** When staff last lifted that. Reports from before it pause nobody again. */
		pauseLiftedAt: v.optional(v.number()),
		photoUrl: v.optional(v.string()),
		ratingCount: v.optional(v.number()),

		// Convex has no count operator.
		ratingSum: v.optional(v.number()),
		specialties: v.optional(v.array(specialtyValidator)),
		updatedAt: v.number(),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_complete_and_active", ["complete", "active"]),
};
