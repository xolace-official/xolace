import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { statusOf } from "../chat/core/lifecycle";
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

/**
 * Where a request that got no yes leaves the pair's row: closed, or resting again when the chat
 * they already have still is. The row and the core never say different things (ADR 0015).
 */
export async function closeWaiting(
	ctx: MutationCtx,
	{ _id, conversationId }: Chat,
	why:
		| { closedReason: "declined"; declinedAt: number }
		| { closedReason: "expired" }
) {
	const isResting =
		conversationId && (await statusOf(ctx, conversationId)) === "resting";
	await ctx.db.patch("xolacer_conversations", _id, {
		...why,
		requestExpiresAt: undefined,
		status: "closed",
		...(isResting && { closedReason: undefined, status: "resting" }),
	});
}

/** The Xolacer has said no to what was asked last. A row that rests again keeps only when. */
export const wasDeclined = ({ declinedAt, requestedAt, status }: Chat) =>
	status !== "requested" &&
	declinedAt !== undefined &&
	declinedAt >= requestedAt;

/** The Xolacer's no to a request that is waiting. Who may say it is the caller's to check. */
export async function declineWaiting(ctx: MutationCtx, chat: Chat) {
	await closeWaiting(ctx, chat, {
		closedReason: "declined",
		declinedAt: Date.now(),
	});
	await notifyConversation(ctx, "chat_declined", chat._id, chat.userProfileId);
}
