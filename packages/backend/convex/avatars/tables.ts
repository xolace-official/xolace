import { defineTable } from "convex/server";
import { v } from "convex/values";

export const avatarsTables = {
	avatars: defineTable({
		isDefault: v.boolean(),
		key: v.string(),
		label: v.string(),
		order: v.number(),
		storageId: v.id("_storage"),
		tier: v.union(v.literal("free"), v.literal("premium")),
		url: v.string(),
	})
		.index("by_key", ["key"])
		.index("by_tier_order", ["tier", "order"]),
};
