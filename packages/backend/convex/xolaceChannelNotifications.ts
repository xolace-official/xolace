import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { getStreamUnreadCount } from "./integrations/stream";

// DEPRECATED(remove-after: app >= first store version with Chat v1): chat/announcementPush.ts.
export const sendXolaceChannelPush = internalAction({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		silent: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		let badge: number | undefined;
		try {
			badge = await getStreamUnreadCount(args.emotionalProfileId);
		} catch (error) {
			console.warn(
				"[chat] unread count unavailable, sending without badge",
				error
			);
		}
		if (args.silent && badge === undefined) {
			return null;
		}
		const sent: null = await ctx.runMutation(internal.chatNotifications.send, {
			badge,
			emotionalProfileId: args.emotionalProfileId,
			silent: args.silent,
			type: "xolace_message",
		});
		return sent;
	},
	returns: v.null(),
});

// DEPRECATED(remove-after: app >= first store version with Chat v1): chat/announcementPush.ts.
export const broadcastXolaceChannelPush = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
		excludeProfileId: v.id("emotional_profiles"),
		silent: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const { page, isDone, continueCursor } = await ctx.db
			.query("emotional_profiles")
			.paginate({ cursor: args.cursor ?? null, numItems: 500 });

		for (const profile of page) {
			if (profile._id === args.excludeProfileId) {
				continue;
			}
			await ctx.scheduler.runAfter(
				0,
				internal.xolaceChannelNotifications.sendXolaceChannelPush,
				{
					emotionalProfileId: profile._id,
					silent: args.silent,
				}
			);
		}

		if (!isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.xolaceChannelNotifications.broadcastXolaceChannelPush,
				{
					cursor: continueCursor,
					excludeProfileId: args.excludeProfileId,
					silent: args.silent,
				}
			);
		}
		return null;
	},
	returns: v.null(),
});
