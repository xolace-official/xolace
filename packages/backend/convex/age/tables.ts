import { defineTable } from "convex/server";
import { v } from "convex/values";
import { platformValidator } from "../lib/validators";

/** The gates that ask for a date of birth. Widened, never narrowed (store-gap). */
export const ageSurfaceValidator = v.union(
	v.literal("xolacer_chat"),
	v.literal("letters"),
	/** Putting a support kit on the shelf (#1244). */
	v.literal("kit_submission")
);

export const ageTables = {
	age_declarations: defineTable({
		appVersion: v.optional(v.string()),
		dateOfBirth: v.string(),
		declaredAt: v.number(),
		platform: platformValidator,
		promptVersion: v.string(),
		source: v.literal("self"),
		surface: ageSurfaceValidator,
		userId: v.id("users"),
	}).index("by_user_declared", ["userId", "declaredAt"]),
};
