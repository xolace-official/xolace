import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	escalationSourceValidator,
	resourceValidator,
} from "../lib/validators";

export const escalationTables = {
	escalation_events: defineTable({
		actionTaken: v.union(
			v.literal("resources_shown"),
			v.literal("warm_handoff_offered"),
			v.literal("crisis_line_presented"),
			v.literal("session_redirected")
		),

		// Set with the source `chat`: which conversation, never what was said in it.
		chatConversationId: v.optional(v.id("chat_conversations")),

		createdAt: v.number(),
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		followUpCardId: v.optional(v.id("follow_up_cards")),
		inboundEventId: v.optional(v.id("inbound_events")),

		resourcesPresented: v.array(v.union(v.string(), resourceValidator)),
		reviewedAt: v.optional(v.number()),

		reviewedBy: v.optional(v.string()),

		reviewedByHuman: v.boolean(),
		reviewerNotes: v.optional(v.string()),
		sessionId: v.optional(v.id("sessions")),

		source: v.optional(escalationSourceValidator),

		triggerConfidence: v.number(),

		triggerEvidence: v.string(),

		triggerType: v.union(
			v.literal("explicit_crisis_language"),
			v.literal("implicit_risk_language"),
			v.literal("pattern_escalation"),
			v.literal("crisis_keywords"),
			v.literal("user_requested")
		),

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

		.index("by_review_status", ["reviewedByHuman", "createdAt"])

		.index("by_trigger_type", ["triggerType", "createdAt"]),
};
