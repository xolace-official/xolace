import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { chatLive } from "../chat/live";
import type { RequestPushType } from "./push";

/** Tells them of a request, or the answer to theirs, on the phones they have, old builds and new. */
export async function notifyConversation(
	ctx: MutationCtx,
	type: RequestPushType,
	requestId: Id<"xolacer_conversations">,
	recipientProfileId: Id<"emotional_profiles">,
	counterpartName?: string
) {
	const isLive = chatLive();
	await ctx.scheduler.runAfter(0, internal.chatNotifications.send, {
		// With Chat v1 on, the id opens nothing an old build has: without one, a tap leads to Connect.
		conversationId: isLive && type === "chat_accepted" ? undefined : requestId,
		counterpartName,
		emotionalProfileId: recipientProfileId,
		type,
	});
	if (isLive) {
		await ctx.scheduler.runAfter(0, internal.xolacers.push.answer, {
			requestId,
			type,
		});
	}
}
