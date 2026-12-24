import { vWorkIdValidator } from "@convex-dev/workpool";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	channelErrorKindValidator,
	channelPlanValidator,
	deliveryStatusValidator,
	emailChannelStatusValidator,
	followUpTierValidator,
	identityStatusValidator,
	inboundStatusValidator,
	linkSourceValidator,
	outreachChannelValidator,
	outreachContentValidator,
	outreachIntentValidator,
	outreachMomentValidator,
	outreachOutcomeValidator,
	outreachProvenanceValidator,
	outreachVariantsValidator,
	pendingBurstValidator,
	replyCountValidator,
	revokedReasonValidator,
	suppressedReasonValidator,
} from "./validators";

export const outreachTables = {
	channel_identities: defineTable({
		awaitingReflection: v.optional(
			v.object({ cardId: v.id("follow_up_cards"), until: v.number() })
		),
		channel: outreachChannelValidator,
		country: v.optional(v.string()),
		displayHandle: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		externalId: v.string(),
		historyClearedAt: v.optional(v.number()),
		lastCrisisAt: v.optional(v.number()),
		lastInboundAt: v.optional(v.number()),
		linkedAt: v.number(),
		pendingBurst: v.optional(pendingBurstValidator),
		recentTurns: v.optional(
			v.array(
				v.object({
					at: v.number(),
					role: v.union(v.literal("person"), v.literal("xolace")),
					text: v.string(),
				})
			)
		),
		replyCount: v.optional(replyCountValidator),
		revokedAt: v.optional(v.number()),
		revokedReason: v.optional(revokedReasonValidator),
		screening: v.optional(v.object({ count: v.number(), until: v.number() })),
		// Dropped 48 h after the move, when Telegram no longer lets a bot
		// delete any of them.
		sentMessages: v.optional(
			v.array(v.object({ at: v.number(), id: v.string() }))
		),
		status: identityStatusValidator,
		telegramUserId: v.optional(v.string()),
		tokenIdentifier: v.string(),
		windowExpiresAt: v.optional(v.number()),
	})
		.index("by_channel_external", ["channel", "externalId"])
		.index("by_profile_channel", ["emotionalProfileId", "channel"])
		.index("by_profile_channel_status", [
			"emotionalProfileId",
			"channel",
			"status",
		])
		.index("by_status_revokedAt", ["status", "revokedAt"]),

	channel_link_tokens: defineTable({
		channel: outreachChannelValidator,
		consentLanguageVersion: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		expiresAt: v.number(),
		regionCode: v.optional(v.string()),
		source: v.optional(linkSourceValidator),
		tokenHash: v.string(),
		usedAt: v.optional(v.number()),
	})
		.index("by_hash", ["tokenHash"])
		.index("by_profile_channel", ["emotionalProfileId", "channel"]),

	channel_moved_messages: defineTable({
		channel: outreachChannelValidator,
		emotionalProfileId: v.id("emotional_profiles"),
		externalId: v.string(),
		movedAt: v.number(),
		sentMessages: v.array(v.object({ at: v.number(), id: v.string() })),
	}).index("by_profile_channel", ["emotionalProfileId", "channel"]),

	email_channel_states: defineTable({
		changedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		status: emailChannelStatusValidator,
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_status", ["status"]),

	inbound_events: defineTable({
		channel: outreachChannelValidator,
		externalId: v.string(),
		linkTokenHash: v.optional(v.string()),
		payload: v.any(),
		providerEventId: v.string(),
		receivedAt: v.number(),
		requeuedAt: v.optional(v.number()),
		status: inboundStatusValidator,
		workId: v.optional(vWorkIdValidator),
	})
		.index("by_channel_event", ["channel", "providerEventId"])
		.index("by_channel_external", ["channel", "externalId"])
		.index("by_status_received", ["status", "receivedAt"])
		.index("by_received", ["receivedAt"]),

	outreach: defineTable({
		answeredAt: v.optional(v.number()),
		content: outreachContentValidator,
		createdAt: v.number(),
		dedupeKey: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		followUpId: v.optional(v.id("follow_up_cards")),
		intent: outreachIntentValidator,
		// On an event check-in queued on push whose next step was going to offer
		// a kit item: the tools that fitted it (#1252), asked again as it's sent
		// (`kits/checkInHint.ts`).
		kitHint: v.optional(v.array(v.id("memory_items"))),
		moment: v.optional(outreachMomentValidator),
		outcome: outreachOutcomeValidator,
		provenance: outreachProvenanceValidator,
		resultedInSession: v.optional(v.boolean()),
		sendAt: v.optional(v.number()),
		suppressedReason: v.optional(suppressedReasonValidator),
		tier: v.optional(followUpTierValidator),
		variants: v.optional(outreachVariantsValidator),
	})
		.index("by_dedupe", ["dedupeKey"])
		.index("by_profile_created", ["emotionalProfileId", "createdAt"])
		.index("by_follow_up", ["followUpId"]),

	outreach_channels: defineTable({
		channel: outreachChannelValidator,
		enabled: v.boolean(),
		plan: channelPlanValidator,
		updatedAt: v.number(),
		updatedBy: v.optional(v.string()),
	}).index("by_channel", ["channel"]),

	outreach_deliveries: defineTable({
		attempts: v.number(),
		channel: outreachChannelValidator,
		checkInOpen: v.optional(v.literal(true)),
		collapsedAt: v.optional(v.number()),
		createdAt: v.number(),
		error: v.optional(
			v.object({
				code: v.optional(v.string()),
				kind: channelErrorKindValidator,
			})
		),
		finishedAt: v.optional(v.number()),
		isFallback: v.boolean(),
		notificationLogId: v.optional(v.id("notification_log")),
		outreachId: v.id("outreach"),
		providerChatId: v.optional(v.string()),
		providerMessageId: v.optional(v.string()),
		resendEmailId: v.optional(v.string()),
		revealedAt: v.optional(v.number()),
		sentAt: v.optional(v.number()),
		status: deliveryStatusValidator,
		workId: v.optional(v.string()),
	})
		.index("by_outreach", ["outreachId"])
		.index("by_channel_provider_message", ["channel", "providerMessageId"])
		// Resend's id for an email, for an event that arrives after the
		// component's daily cleanup deleted its copy.
		.index("by_channel_resend_email", ["channel", "resendEmailId"])
		.index("by_chat_check_in", ["providerChatId", "checkInOpen"]),

	telegram_bot: defineTable({
		configuredAt: v.number(),
		lastPendingUpdateCount: v.optional(v.number()),
		secretHash: v.string(),
		username: v.string(),
	}),
};
