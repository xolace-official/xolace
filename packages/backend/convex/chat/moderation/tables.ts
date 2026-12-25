import { defineTable } from "convex/server";
import { v } from "convex/values";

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
};
