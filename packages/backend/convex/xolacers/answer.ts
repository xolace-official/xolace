import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { presentProfileIds } from "../presence";
import { captureRequest } from "./analytics";
import { notifyConversation } from "./notify";

type Chat = Doc<"xolacer_conversations">;

export async function captureRequestAccepted(ctx: MutationCtx, chat: Chat) {
	try {
		const recipientPresent = (await presentProfileIds(ctx)).has(
			chat.xolacerProfileId
		);
		await captureRequest(
			ctx,
			"xolacer_request_accepted",
			chat.xolacerProfileId,
			{ latencyMs: Date.now() - chat.requestedAt, recipientPresent }
		);
	} catch (error) {
		console.error("[xolacers] who is here couldn't be read", error);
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
