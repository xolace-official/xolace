import { defineTable } from "convex/server";
import { v } from "convex/values";

export const exercisesTables = {
	exercises: defineTable({
		active: v.boolean(),

		createdAt: v.number(),

		estimatedMinutes: v.number(),

		intensityRange: v.object({
			max: v.number(),
			min: v.number(),
		}),

		steps: v.array(
			v.object({
				breathCycles: v.optional(v.number()),
				breathPattern: v.optional(
					v.union(
						v.literal("physiological_sigh"),
						v.literal("extended_exhale"),
						v.literal("slow_exhale")
					)
				),
				content: v.string(),
				defaultContent: v.optional(v.string()),
				durationSeconds: v.optional(v.number()),
				hapticIntensity: v.optional(
					v.union(v.literal("light"), v.literal("medium"), v.literal("heavy"))
				),
				order: v.number(),
				promptMaxSeconds: v.optional(v.number()),
				promptPlaceholder: v.optional(v.string()),
				slotKeys: v.optional(v.array(v.string())),
				syncToBreath: v.optional(v.boolean()),
				type: v.union(
					v.literal("text"),
					v.literal("timer"),
					v.literal("prompt"),
					v.literal("breath"),
					v.literal("haptic"),
					v.literal("private_prompt")
				),
			})
		),

		targetEmotions: v.array(v.string()),
		title: v.string(),

		type: v.union(
			v.literal("breathing"),
			v.literal("body_scan"),
			v.literal("grounding"),
			v.literal("self_compassion"),
			v.literal("cognitive_reframe"),
			v.literal("visualization"),
			v.literal("journaling_prompt")
		),
		updatedAt: v.number(),
	})
		.index("by_active", ["active"])
		.index("by_title", ["title"]),
};
