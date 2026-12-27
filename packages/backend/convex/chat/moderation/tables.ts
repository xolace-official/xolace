import { defineTable } from "convex/server";
import { v } from "convex/values";
import { findingsFields, verdictSourceValidator } from "./validators";

/**
 * Chat's moderation tables (`docs/plan/chat-v1.md` §1.2). Named `moderation_*`, not
 * `chat_*`, so they stay outside the core's wall. The plan's other tables, and a
 * restriction's `reportId` and `byClerkUserId`, arrive with the tickets that write them.
 */
export const chatModerationTables = {
	/** Every `restrict` row is a strike. */
	moderation_restrictions: defineTable({
		by: v.union(v.literal("staff"), v.literal("auto")),
		createdAt: v.number(),
		kind: v.union(v.literal("restrict"), v.literal("ban")),
		liftedAt: v.optional(v.number()),
		profileId: v.id("emotional_profiles"),
		/** None on a ban. */
		until: v.optional(v.number()),
	}).index("by_profile_and_createdAt", ["profileId", "createdAt"]),

	/** One row per check result, of a message or an edit of one, and one for a release no check decided. */
	moderation_verdicts: defineTable({
		...findingsFields,
		at: v.number(),
		conversationId: v.id("chat_conversations"),
		/** What it did to the message; `none` when it left it, or came second. */
		decision: v.union(
			v.literal("release"),
			v.literal("block"),
			v.literal("none")
		),
		/** On an edit's: the message's own have none. */
		editId: v.optional(v.id("chat_edits")),
		itemId: v.id("chat_items"),
		/** It came after the message was released. */
		late: v.optional(v.boolean()),
		source: verdictSourceValidator,
	})
		.index("by_conversation", ["conversationId"])
		.index("by_item_and_edit", ["itemId", "editId"]),
};
