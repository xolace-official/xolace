import { defineTable } from "convex/server";
import { v } from "convex/values";

export const privacyTables = {
	consent_records: defineTable({
		consentLanguageVersion: v.string(),

		consentType: v.union(
			v.literal("reflection_pool_contribution"),
			v.literal("nudge_delivery"),
			v.literal("pattern_analysis"),
			v.literal("anonymized_research"),
			v.literal("voice_processing"),
			v.literal("therapy_summary_sharing"),
			v.literal("telegram_outreach"),
			v.literal("letters_receive")
		),

		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),

		grantedAt: v.optional(v.number()),
		revokedAt: v.optional(v.number()),

		status: v.union(v.literal("granted"), v.literal("revoked")),
	}).index("by_profile_type", [
		"emotionalProfileId",
		"consentType",
		"createdAt",
	]),
};
