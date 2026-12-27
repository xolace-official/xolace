import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { posthog } from "../posthog";
import { presentProfileIds } from "../presence";
import { notifyConversation } from "./notify";

type Chat = Doc<"xolacer_conversations">;

export async function captureRequestAccepted(ctx: MutationCtx, chat: Chat) {
	try {
		const recipientPresent = (await presentProfileIds(ctx)).has(
			chat.xolacerProfileId
		);
		await posthog.capture(ctx, {
			distinctId: chat.xolacerProfileId,
			event: "xolacer_request_accepted",
			properties: {
				latencyMs: Date.now() - chat.requestedAt,
				recipientPresent,
			},
		});
	} catch (error) {
		console.error("xolacer_request_accepted capture failed", error);
	}
}

/** The Xolacer's no to a request that is waiting. Who may say it is the caller's to check. */
export async function declineWaiting(ctx: MutationCtx, chat: Chat) {
	await ctx.db.patch("xolacer_conversations", chat._id, {
		closedReason: "declined",
		declinedAt: Date.now(),
		requestExpiresAt: undefined,
		status: "closed",
	});
	await notifyConversation(ctx, "chat_declined", chat._id, chat.userProfileId);
}
