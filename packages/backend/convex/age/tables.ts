import { defineTable } from "convex/server";
import { v } from "convex/values";
import { platformValidator } from "../lib/validators";
import { ageSurfaceValidator } from "./validators";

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
