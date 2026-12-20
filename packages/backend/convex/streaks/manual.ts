import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { activityActionTypeValidator } from "../lib/validators";
import { recordActivity } from "./activityLog";
import { reviveStreak } from "./revive";

export const recordActivityManual = internalMutation({
	args: {
		actionType: activityActionTypeValidator,
		emotionalProfileId: v.id("emotional_profiles"),
		timestamp: v.optional(v.number()),
	},
	handler: async (ctx, args) => {
		await recordActivity(ctx, args);
		return null;
	},
	returns: v.null(),
});

export const reviveManual = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			throw new Error("Profile not found");
		}
		return reviveStreak(ctx, profile);
	},
	returns: v.number(),
});
