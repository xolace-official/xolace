import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { ChatNotificationType } from "../lib/chatNotifications";

/** `conversationId`: what a tap opens. Without it, a tap leads to Connect. */
export async function notifyConversation(
	ctx: MutationCtx,
	type: ChatNotificationType,
	conversationId: Id<"xolacer_conversations"> | undefined,
	recipientProfileId: Id<"emotional_profiles">,
	counterpartName?: string
) {
	await ctx.scheduler.runAfter(0, internal.chatNotifications.send, {
		conversationId,
		counterpartName,
		emotionalProfileId: recipientProfileId,
		type,
	});
}
