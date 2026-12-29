import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { statusOf } from "../chat/core/lifecycle";
import { chatLive } from "../chat/live";
import { presentProfileIds } from "../presence";
import { captureXolacerChat } from "./analytics";
import { restCore } from "./moves";
import { notifyConversation } from "./notify";

type Chat = Doc<"xolacer_conversations">;

export async function captureRequestAccepted(ctx: MutationCtx, chat: Chat) {
	try {
		const recipientPresent = (await presentProfileIds(ctx)).has(
			chat.xolacerProfileId
		);
		await captureXolacerChat(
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
 * Where a request that got no yes leaves the pair's row: closed, or resting again when they
 * already have a chat that hasn't ended. The row and the core never say different things
 * (ADR 0015), so one that is open there comes to rest too.
 */
export async function closeWaiting(
	ctx: MutationCtx,
	{ _id, conversationId, xolacerProfileId }: Chat,
	why:
		| { closedReason: "declined"; declinedAt: number | undefined }
		| { closedReason: "expired" }
) {
	const rests =
		conversationId && (await statusOf(ctx, conversationId)) !== "closed";
	await ctx.db.patch("xolacer_conversations", _id, {
		...why,
		requestExpiresAt: undefined,
		status: "closed",
		unseenAnswer: chatLive() ? why.closedReason : undefined,
		...(rests && { closedReason: undefined, status: "resting" }),
	});
	if (rests) {
		await restCore(ctx, conversationId, {
			by: why.closedReason === "declined" ? xolacerProfileId : undefined,
			now: Date.now(),
		});
	}
}

/** The Xolacer has said no to what was asked last. A row that rests again keeps only when. */
export const wasDeclined = ({ declinedAt, requestedAt }: Chat) =>
	declinedAt !== undefined && declinedAt >= requestedAt;

/**
 * The Xolacer's no to a request that is waiting. Who may say it is the caller's to check. One that
 * isn't theirs (`pause.ts`) reads the same, and starts no wait before the pair can talk again.
 */
export async function declineWaiting(
	ctx: MutationCtx,
	chat: Chat,
	{ isTheirs } = { isTheirs: true }
) {
	await closeWaiting(ctx, chat, {
		closedReason: "declined",
		declinedAt: isTheirs ? Date.now() : undefined,
	});
	await notifyConversation(ctx, "chat_declined", chat._id, chat.userProfileId);
}
