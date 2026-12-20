import { defineTable } from "convex/server";
import { v } from "convex/values";

export const appVersionTables = {
	app_version_minimums: defineTable({
		minimum: v.union(v.string(), v.null()),
		platform: v.union(v.literal("ios"), v.literal("android")),
		updatedAt: v.number(),
		updatedBy: v.string(),
	}).index("by_platform", ["platform"]),
};
