import { defineTable } from "convex/server";
import { v } from "convex/values";

export const talkTables = {
	talk_conversations: defineTable({
		conversationId: v.string(),
		providerDeletedAt: v.optional(v.number()),
		sessionId: v.id("sessions"),
		talkKey: v.string(),
	})
		.index("by_sessionId", ["sessionId"])
		.index("by_providerDeletedAt_and_conversationId", [
			"providerDeletedAt",
			"conversationId",
		]),

	talk_turns: defineTable({
		// The companion's reply as we served it, until ElevenLabs' next resend
		// of the history (what was actually spoken) replaces it.
		provisional: v.optional(v.boolean()),
		role: v.union(v.literal("person"), v.literal("companion")),
		seq: v.number(),
		sessionId: v.id("sessions"),
		text: v.string(),
	}).index("by_session_and_seq", ["sessionId", "seq"]),
};
