import { defineTable } from "convex/server";
import { type ObjectType, v } from "convex/values";
import type { BlockReason } from "../validators";

export const checkValidator = v.union(
	v.literal("regex"),
	v.literal("moderation"),
	v.literal("decisions")
);

/** What a row in `moderation_verdicts` came from. */
export const verdictSourceValidator = v.union(
	checkValidator,
	/** Nothing had decided in time, so the message was let through. */
	v.literal("fallback"),
	/** The message was still waiting a minute on: the cron let it through. */
	v.literal("backstop")
);

/** What one check found, which its verdict keeps. Never the message's words. */
export const findingsFields = {
	/** What it found: a reason to block, or a self-harm signal, which never is one. */
	categories: v.array(v.string()),
	/** It gave no answer. */
	failed: v.optional(v.boolean()),
	modelVersion: v.optional(v.string()),
	scores: v.record(v.string(), v.number()),
};
export type Findings = ObjectType<typeof findingsFields> & {
	/** Why it blocks the message, if it does. */
	reason?: BlockReason;
};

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

	/** One row per check result, and one for a release no check decided. */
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
		itemId: v.id("chat_items"),
		/** It came after the message was released. */
		late: v.optional(v.boolean()),
		source: verdictSourceValidator,
	})
		.index("by_conversation", ["conversationId"])
		.index("by_item", ["itemId"]),
};
