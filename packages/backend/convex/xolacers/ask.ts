import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import { blockedBetween } from "../chat/core/blocks";
import { camperName } from "../lib/camperTag";
import {
	declineCooldownUntil,
	isPairBlocked,
	REQUEST_EXPIRY_MS,
} from "../lib/conversationGating";
import {
	type ConversationOrigin,
	conversationOrigin,
	SUGGESTION_ORIGIN_WINDOW_MS,
} from "../lib/xolacerSuggestion";
import { posthog } from "../posthog";
import { ensureCamperName, newCamperTag } from "./camperNames";
import { requestLapsed } from "./expiry";
import { openLimitReached, pendingLimitReached } from "./limits";
import { notifyConversation } from "./notify";
import {
	countOpen,
	getXolacerProfileByProfileId,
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
	| { state: "blocked" | "left" | "not_taking" }
	| { max: number; state: "pending_limit" | "seeker_limit" };

/** This pair's chat, if it is open or a request in it still waits: nothing to ask for. */
export const liveChat = (chat: Chat | null, now: number): Chat | null =>
	chat?.status === "open" ||
	(chat?.status === "requested" && !requestLapsed(chat, now))
		? chat
		: null;

/**
 * The rules for asking, for builds on Stream and on Chat v1 alike: what each is told of them, and
 * what a resting chat means to it, is its own function's to say. Age is checked there too.
 */
export async function askStanding(
	ctx: QueryCtx,
	{ forward: chat, reverse }: Pair,
	{
		now,
		profileId,
		xolacerProfileId,
	}: { now: number; profileId: ProfileId; xolacerProfileId: ProfileId }
): Promise<AskStanding> {
	const xolacer = await getXolacerProfileByProfileId(ctx, xolacerProfileId);
	const openCount = await countOpen(ctx, xolacerProfileId);
	if (!xolacerAvailable(xolacer, openCount)) {
		return { state: "not_taking" };
	}
	const live = liveChat(chat, now);
	if (live) {
		return { chat: live, state: "live" };
	}
	if (
		isPairBlocked(chat, reverse) ||
		(await blockedBetween(ctx, profileId, xolacerProfileId))
	) {
		return { state: "blocked" };
	}
	if (chat?.status === "resting") {
		return { chat, state: "resting", xolacer };
	}
	if (chat?.closedReason === "xolacer_left") {
		return { state: "left" };
	}
	const until = declineCooldownUntil(chat, now);
	if (until !== undefined) {
		return { state: "cooldown", until };
	}
	return (
		(await askLimit(ctx, profileId, now)) ?? { chat, state: "can", xolacer }
	);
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

async function captureRequestSent(
	ctx: MutationCtx,
	distinctId: ProfileId,
	origin: ConversationOrigin
) {
	try {
		await posthog.capture(ctx, {
			distinctId,
			event: "xolacer_request_sent",
			properties: { origin },
		});
	} catch (error) {
		console.error("xolacer_request_sent capture failed", error);
	}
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
			closedReason: undefined,
			deletedByUser: undefined,
			deletedByXolacer: undefined,
			restingReason: undefined,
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
	await captureRequestSent(ctx, profileId, origin);
	await notifyConversation(
		ctx,
		"chat_request",
		requestId,
		xolacerProfileId,
		name
	);
	return requestId;
}
