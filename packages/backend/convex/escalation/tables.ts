import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	actionTakenValidator,
	escalationSourceValidator,
	escalationTriggerValidator,
	resourceValidator,
} from "../lib/validators";

export const escalationTables = {
	escalation_events: defineTable({
		actionTaken: actionTakenValidator,

		// Set with the source `chat`: which conversation, never what was said in it.
		chatConversationId: v.optional(v.id("chat_conversations")),

		createdAt: v.number(),
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		followUpCardId: v.optional(v.id("follow_up_cards")),
		inboundEventId: v.optional(v.id("inbound_events")),
		/** With `reported_concern`: the report, which says who it is about. This never does. */
		reportId: v.optional(v.id("moderation_reports")),

		resourcesPresented: v.array(v.union(v.string(), resourceValidator)),
		reviewedAt: v.optional(v.number()),

		reviewedBy: v.optional(v.string()),

		reviewedByHuman: v.boolean(),
		reviewerNotes: v.optional(v.string()),
		sessionId: v.optional(v.id("sessions")),

		source: v.optional(escalationSourceValidator),

		triggerConfidence: v.number(),

		triggerEvidence: v.string(),

		triggerType: escalationTriggerValidator,

		userResponse: v.optional(
			v.union(
				v.literal("engaged"),
				v.literal("dismissed"),
				v.literal("no_response")
			)
		),
	})
		.index("by_profile", ["emotionalProfileId", "createdAt"])

		.index("by_session", ["sessionId"])

		.index("by_card", ["followUpCardId"])

		.index("by_report", ["reportId"])

		.index("by_review_status", ["reviewedByHuman", "createdAt"])

		.index("by_trigger_type", ["triggerType", "createdAt"]),
};
