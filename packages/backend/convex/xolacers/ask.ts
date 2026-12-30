import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import { blockedBetween } from "../chat/core/blocks";
import { camperName } from "../lib/camperTag";
import {
	declineCooldownUntil,
	isPairBlocked,
	REQUEST_EXPIRY_MS,
	requestLapsed,
} from "../lib/conversationGating";
import {
	type ConversationOrigin,
	conversationOrigin,
	SUGGESTION_ORIGIN_WINDOW_MS,
} from "../lib/xolacerSuggestion";
import { captureXolacerChat } from "./analytics";
import { ensureCamperName, newCamperTag } from "./camperNames";
import { openLimitReached, pendingLimitReached } from "./limits";
import { notifyConversation } from "./notify";
import {
	countOpen,
	getXolacerProfileByProfileId,
	isPaused,
	type loadPairRows,
	xolacerAvailable,
} from "./read";

type Chat = Doc<"xolacer_conversations">;
type ProfileId = Id<"emotional_profiles">;
type Pair = Awaited<ReturnType<typeof loadPairRows>>;

/** What a seeker is to this Xolacer now, by the rules for asking. */
export type AskStanding =
	| { chat: Chat | null; state: "can"; xolacer: Doc<"xolacer_profiles"> }
	/** They have asked, or are talking. */
	| { chat: Chat; state: "live" }
	| { chat: Chat; state: "resting"; xolacer: Doc<"xolacer_profiles"> }
	| { state: "cooldown"; until: number }
	| { state: "blocked" | "not_taking" }
	| { state: "left" }
	| { max: number; state: "pending_limit" | "seeker_limit" };

/** This pair's chat, if it is open or a request in it still waits: nothing to ask for. */
export const openOrWaiting = (chat: Chat | null, now: number): Chat | null =>
	chat?.status === "open" ||
	(chat?.status === "requested" && !requestLapsed(chat, now))
		? chat
		: null;

/**
 * The rules between the two, in their order, for builds on Stream and on Chat v1 alike: what each
 * is told of them, and what a resting chat means to it, is its own function's to say. Age is checked
 * there too, and what stops the seeker asking anyone (`askLimit`).
 */
export function standingBetween(
	{
		blocked,
		chat,
		openCount,
		xolacer,
	}: {
		blocked: boolean;
		chat: Chat | null;
		/** How many chats the Xolacer has open. */
		openCount: number;
		xolacer: Doc<"xolacer_profiles"> | null;
	},
	now: number
): Exclude<AskStanding, { max: number }> {
	if (!xolacerAvailable(xolacer, openCount) || isPaused(xolacer)) {
		return { state: "not_taking" };
	}
	const live = openOrWaiting(chat, now);
	if (live) {
		return { chat: live, state: "live" };
	}
	if (blocked) {
		return { state: "blocked" };
	}
	// They ended it: for good, by this rule alone. So did the deletion of an account, also one that
	// was signed in to again before it was all gone, and from when the deletion comes to the chat.
	if (
		chat?.erasingSince !== undefined ||
		chat?.closedReason === "xolacer_left" ||
		chat?.closedReason === "account_deleted"
	) {
		return { state: "left" };
	}
	// Before resting: a no to asking again in a chat that rests leaves it resting.
	const until = declineCooldownUntil(chat, now);
	if (until !== undefined) {
		return { state: "cooldown", until };
	}
	return chat?.status === "resting"
		? { chat, state: "resting", xolacer }
		: { chat, state: "can", xolacer };
}

/** `standingBetween`, and the seeker's own limits, for builds on Stream. */
export async function askStanding(
	ctx: QueryCtx,
	{ forward: chat, reverse }: Pair,
	{
		now,
		profileId,
		xolacerProfileId,
	}: { now: number; profileId: ProfileId; xolacerProfileId: ProfileId }
): Promise<AskStanding> {
	const standing = standingBetween(
		{
			blocked:
				isPairBlocked(chat, reverse) ||
				(await blockedBetween(ctx, profileId, xolacerProfileId)),
			chat,
			openCount: await countOpen(ctx, xolacerProfileId),
			xolacer: await getXolacerProfileByProfileId(ctx, xolacerProfileId),
		},
		now
	);
	return standing.state === "can"
		? ((await askLimit(ctx, profileId, now)) ?? standing)
		: standing;
}

/** What stops this seeker asking anyone. */
export async function askLimit(
	ctx: QueryCtx,
	profileId: ProfileId,
	now: number
): Promise<Extract<AskStanding, { max: number }> | null> {
	const open = await openLimitReached(ctx, "seeker", profileId);
	if (open !== null) {
		return { max: open, state: "seeker_limit" };
	}
	const pending = await pendingLimitReached(ctx, profileId, now);
	return pending === null ? null : { max: pending, state: "pending_limit" };
}

async function deriveOrigin(
	ctx: QueryCtx,
	userProfileId: ProfileId,
	xolacer: Doc<"xolacer_profiles">,
	now: number
): Promise<ConversationOrigin> {
	for await (const { suggestedSpecialty } of ctx.db
		.query("emotional_metadata")
		.withIndex("by_profile_createdAt", (q) =>
			q
				.eq("emotionalProfileId", userProfileId)
				.gte("createdAt", now - SUGGESTION_ORIGIN_WINDOW_MS)
		)) {
		if (
			suggestedSpecialty &&
			conversationOrigin([suggestedSpecialty], xolacer.specialties) ===
				"suggestion"
		) {
			return "suggestion";
		}
	}
	return "direct";
}

/** Asks this Xolacer, once `askStanding` says they can be: on the pair's one row, if it is there. */
export async function sendRequest(
	ctx: MutationCtx,
	{
		chat,
		now,
		profileId,
		xolacer,
	}: {
		chat: Chat | null;
		now: number;
		profileId: ProfileId;
		xolacer: Doc<"xolacer_profiles">;
	}
): Promise<Id<"xolacer_conversations">> {
	const xolacerProfileId = xolacer.emotionalProfileId;
	const origin = await deriveOrigin(ctx, profileId, xolacer, now);
	const asked = {
		origin,
		requestExpiresAt: now + REQUEST_EXPIRY_MS,
		requestedAt: now,
		status: "requested" as const,
	};
	let requestId: Id<"xolacer_conversations">;
	let name: string;
	if (chat) {
		requestId = chat._id;
		await ctx.db.patch("xolacer_conversations", requestId, {
			...asked,
			answerShownAt: undefined,
			closedReason: undefined,
			deletedByUser: undefined,
			deletedByXolacer: undefined,
			unseenAnswer: undefined,
			// They were back in time.
			xolacerDeletedAt: undefined,
		});
		name = await ensureCamperName(ctx, chat);
	} else {
		const camperTag = await newCamperTag(ctx, xolacerProfileId);
		requestId = await ctx.db.insert("xolacer_conversations", {
			...asked,
			camperTag,
			userProfileId: profileId,
			xolacerProfileId,
		});
		name = camperName(camperTag);
		await awardAchievement(ctx, profileId, "asked-for-chat");
	}
	await captureXolacerChat(ctx, "xolacer_request_sent", profileId, { origin });
	await notifyConversation(
		ctx,
		"chat_request",
		requestId,
		xolacerProfileId,
		name
	);
	return requestId;
}
