/**
 * The Gifts push switch (#1032), kept in `preferences.notifications.gifts`
 * (a notification preference like `letters`; absent = on) and read and
 * written here, as letters' and pieces' own switches are. It stops the
 * giver's "Your gift was claimed" push (`push.ts`).
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { updateNotificationPrefs } from "../lib/notificationPrefs";

export const getPush = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();
		return preferences?.notifications.gifts !== false;
	},
	returns: v.boolean(),
});

export const setPush = mutation({
	args: { on: v.boolean() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		// Every account gets a preferences row at sign-up; none means a broken
		// account, and a switch that silently does nothing would hide it.
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();
		if (!preferences) {
			throw new ConvexError({
				code: "preferences_not_found",
				message: "Preferences not found",
			});
		}
		await updateNotificationPrefs(ctx, profile._id, { gifts: args.on });
		return null;
	},
	returns: v.null(),
});
