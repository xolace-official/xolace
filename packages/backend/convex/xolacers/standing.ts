import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { blockedBetween } from "../chat/core/blocks";
import { isBanned } from "../chat/moderation/restrictions";
import { STOPPED } from "../chat/policy";
import { ERROR_CODES, type ErrorCode } from "../lib/shared";
import type { AskStanding } from "./ask";
import { loadPairBlocked } from "./read";

type ProfileId = Id<"emotional_profiles">;

export const refusal = (
	code: ErrorCode,
	message: string,
	more: { hasPlus?: boolean; max?: number; until?: number } = {}
) => new ConvexError({ code, message, ...more });

/** What a seeker is told when a chat with this Xolacer can't be had now. */
export const NOT_ASKED = {
	banned: [ERROR_CODES.chatBanned, STOPPED[ERROR_CODES.chatBanned]],
	blocked: [ERROR_CODES.chatNotTaking, "They aren't taking new chats now"],
	cooldown: [ERROR_CODES.chatAskCooldown, "You can ask them again later"],
	left: [ERROR_CODES.chatXolacerLeft, "This chat can't be opened again"],
	// The same as a block, so that neither gives the other away.
	not_taking: [ERROR_CODES.chatNotTaking, "They aren't taking new chats now"],
	pending_limit: [ERROR_CODES.chatPendingLimit, "You have requests waiting"],
	restricted: [ERROR_CODES.chatRestricted, STOPPED[ERROR_CODES.chatRestricted]],
	seeker_limit: [ERROR_CODES.chatSeekerLimit, "You have enough chats open"],
} as const satisfies Partial<
	Record<
		AskStanding["state"] | "banned" | "restricted",
		readonly [ErrorCode, string]
	>
>;

const userOf = (ctx: QueryCtx, profileId: ProfileId) =>
	ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.unique();

/** Approved as a Xolacer, and neither suspended nor banned: their profile says none of it. */
export async function isXolacerNow(
	ctx: QueryCtx,
	profileId: ProfileId
): Promise<boolean> {
	const user = await userOf(ctx, profileId);
	return (
		user?.isXolacer === true &&
		user.accountStatus === "active" &&
		!(await isBanned(ctx, profileId))
	);
}

/**
 * Whether there is still a seeker to talk to: neither blocked the other, and the seeker still has
 * chat. A Xolacer is told of none of it.
 */
export async function canStillTalk(
	ctx: QueryCtx,
	{
		userProfileId,
		xolacerProfileId,
	}: Pick<Doc<"xolacer_conversations">, "userProfileId" | "xolacerProfileId">
): Promise<boolean> {
	return !(
		(await userOf(ctx, userProfileId))?.accountStatus !== "active" ||
		(await isBanned(ctx, userProfileId)) ||
		(await loadPairBlocked(ctx, userProfileId, xolacerProfileId)) ||
		(await blockedBetween(ctx, userProfileId, xolacerProfileId))
	);
}
