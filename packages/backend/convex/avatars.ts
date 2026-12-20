import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { requireAuth } from "./lib/auth";
import { requirePremium } from "./lib/premium";

const tierValidator = v.union(v.literal("free"), v.literal("premium"));

/** The curated avatar catalog, free tier first (tier "free" < "premium"). */
export const listAvatars = query({
	args: {},
	handler: async (ctx) => {
		await requireAuth(ctx);
		const rows = await ctx.db
			.query("avatars")
			.withIndex("by_tier_order")
			.take(50);
		return rows.map((a) => ({
			isDefault: a.isDefault,
			key: a.key,
			label: a.label,
			order: a.order,
			tier: a.tier,
			url: a.url,
		}));
	},
	returns: v.array(
		v.object({
			isDefault: v.boolean(),
			key: v.string(),
			label: v.string(),
			order: v.number(),
			tier: tierValidator,
			url: v.string(),
		})
	),
});

/**
 * Set the authenticated user's avatar to a catalog key.
 * Validates the key exists and enforces the tier gate server-side.
 */
export const setAvatar = mutation({
	args: { key: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const avatar = await ctx.db
			.query("avatars")
			.withIndex("by_key", (q) => q.eq("key", args.key))
			.unique();
		if (!avatar) {
			throw new Error(`Unknown avatar: ${args.key}`);
		}

		if (avatar.tier === "premium") {
			await requirePremium(ctx, profile, "premium avatar");
		}

		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();
		if (!prefs) {
			throw new Error("Preferences not found");
		}

		await ctx.db.patch("preferences", prefs._id, { avatarId: args.key });
		return null;
	},
	returns: v.null(),
});

export const seedAvatar = internalMutation({
	args: {
		isDefault: v.boolean(),
		key: v.string(),
		label: v.string(),
		order: v.number(),
		storageId: v.id("_storage"),
		tier: tierValidator,
	},
	handler: async (ctx, args) => {
		const url = await ctx.storage.getUrl(args.storageId);
		if (!url) {
			throw new Error(`No file for storageId ${args.storageId}`);
		}

		const existing = await ctx.db
			.query("avatars")
			.withIndex("by_key", (q) => q.eq("key", args.key))
			.unique();

		const doc = { ...args, url };
		if (existing) {
			await ctx.db.patch("avatars", existing._id, doc);
		} else {
			await ctx.db.insert("avatars", doc);
		}
		return null;
	},
});
