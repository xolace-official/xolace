import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { getStreamUnreadCount } from "./integrations/stream";
import {
	chatNotificationContent,
	chatNotificationsAllowed,
} from "./lib/chatNotifications";
import { chatNotificationSound } from "./lib/notificationSounds";
import { sendPushToProfile } from "./lib/pushNotifications";

/** For builds from before Chat v1. The others have `chat/push.ts`. */
// DEPRECATED(remove-after: app >= first store version with Chat v1): chat/push.ts and xolacers/push.ts.
export const send = internalMutation({
	args: {
		badge: v.optional(v.number()),
		conversationId: v.optional(v.id("xolacer_conversations")),
		counterpartName: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		silent: v.optional(v.boolean()),
		type: v.union(
			v.literal("chat_request"),
			v.literal("chat_accepted"),
			v.literal("chat_declined"),
			v.literal("chat_expired"),
			v.literal("chat_message"),
			v.literal("xolace_message")
		),
	},
	handler: async (ctx, args) => {
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.unique();

		if (!chatNotificationsAllowed(preferences?.notifications)) {
			return null;
		}

		const { title, body } = chatNotificationContent(
			args.type,
			args.counterpartName
		);

		// iOS reads the sound off the payload; Android ignores it and takes the
		// sound from the channel.
		const { sound, channelId } = chatNotificationSound(args.type);

		const data = { conversationId: args.conversationId, type: args.type };
		await sendPushToProfile(ctx, {
			emotionalProfileId: args.emotionalProfileId,
			exceptChatV1: true,
			notification: args.silent
				? // The component's wire validator has title/body optional; only
					// its TS type insists.
					({ badge: args.badge, data } as unknown as {
						title: string;
						data: typeof data;
					})
				: { badge: args.badge, body, channelId, data, sound, title },
		});

		return null;
	},
	returns: v.null(),
});

// DEPRECATED(remove-after: app >= first store version with Chat v1): chat/push.ts.
export const sendMessagePush = internalAction({
	args: {
		conversationId: v.id("xolacer_conversations"),
		counterpartName: v.string(),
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
		// Same-file call: annotated per the Convex guideline on circular inference.
		const sent: null = await ctx.runMutation(internal.chatNotifications.send, {
			badge,
			conversationId: args.conversationId,
			counterpartName: args.counterpartName,
			emotionalProfileId: args.emotionalProfileId,
			silent: args.silent,
			type: "chat_message",
		});
		return sent;
	},
	returns: v.null(),
});
