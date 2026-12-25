import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { ERROR_CODES } from "../lib/shared";
import { membershipOf } from "./core/conversations";

/** The switch for Chat v1: the Convex env var `CHAT_V1_LIVE` (ADR 0019). */
export const chatLive = () => process.env.CHAT_V1_LIVE === "true";

/**
 * The way into every Chat v1 function but `status`: refuses while the switch is
 * off, then says who is asking.
 */
export async function requireChat(ctx: QueryCtx | MutationCtx) {
	if (!chatLive()) {
		throw new ConvexError({
			code: ERROR_CODES.chatNotLive,
			message: "Chat isn't open yet",
		});
	}
	return await requireAuth(ctx);
}

/** `requireChat`, for one conversation the caller is in. */
export async function requireMembership(
	ctx: QueryCtx | MutationCtx,
	conversationId: Id<"chat_conversations">
) {
	const { profile } = await requireChat(ctx);
	const membership = await membershipOf(ctx, conversationId, profile._id);
	if (!membership) {
		throw new ConvexError({
			code: ERROR_CODES.chatNotFound,
			message: "Conversation not found",
		});
	}
	return { membership, profile };
}
