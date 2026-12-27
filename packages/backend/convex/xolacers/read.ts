import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isAtOpenCap, isPairBlocked } from "../lib/conversationGating";

export const closedReasonValidator = v.optional(
	v.union(
		v.literal("declined"),
		v.literal("expired"),
		v.literal("blocked"),
		v.literal("xolacer_left")
	)
);

export const statusValidator = v.union(
	v.literal("requested"),
	v.literal("open"),
	v.literal("resting"),
	v.literal("closed")
);

export const MAX_OPEN_CONVERSATIONS = 8;

const MIN_RATINGS_TO_DISPLAY = 5;

export function chatEnabled() {
	return process.env.XOLACER_CHAT_ENABLED === "true";
}

export function publicRating(profile: Doc<"xolacer_profiles">) {
	const count = profile.ratingCount ?? 0;
	return {
		rating:
			count >= MIN_RATINGS_TO_DISPLAY
				? Math.round(((profile.ratingSum ?? 0) / count) * 10) / 10
				: undefined,
		ratingCount: count,
	};
}

export async function countOpen(
	ctx: QueryCtx,
	xolacerProfileId: Id<"emotional_profiles">
) {
	const open = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_xolacer_and_status", (q) =>
			q.eq("xolacerProfileId", xolacerProfileId).eq("status", "open")
		)
		.take(MAX_OPEN_CONVERSATIONS);
	return open.length;
}

/** The other person of a pair. */
export const otherIn = (
	{
		userProfileId,
		xolacerProfileId,
	}: Pick<Doc<"xolacer_conversations">, "userProfileId" | "xolacerProfileId">,
	profileId: Id<"emotional_profiles">
) => (profileId === userProfileId ? xolacerProfileId : userProfileId);

export async function loadPairRows(
	ctx: QueryCtx,
	userProfileId: Id<"emotional_profiles">,
	xolacerProfileId: Id<"emotional_profiles">
) {
	const forward = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_xolacer", (q) =>
			q
				.eq("userProfileId", userProfileId)
				.eq("xolacerProfileId", xolacerProfileId)
		)
		.unique();
	const reverse = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_xolacer", (q) =>
			q
				.eq("userProfileId", xolacerProfileId)
				.eq("xolacerProfileId", userProfileId)
		)
		.unique();
	return { forward, reverse };
}

export async function loadPairBlocked(
	ctx: QueryCtx,
	userProfileId: Id<"emotional_profiles">,
	xolacerProfileId: Id<"emotional_profiles">
) {
	const { forward, reverse } = await loadPairRows(
		ctx,
		userProfileId,
		xolacerProfileId
	);
	return isPairBlocked(forward, reverse);
}

export function xolacerAvailable(
	profile: Doc<"xolacer_profiles"> | null,
	openCount: number
): profile is Doc<"xolacer_profiles"> {
	return Boolean(
		profile?.complete &&
			profile.active &&
			!isAtOpenCap(openCount, MAX_OPEN_CONVERSATIONS)
	);
}

export async function getXolacerProfileByProfileId(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
) {
	return await ctx.db
		.query("xolacer_profiles")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
}

/**
 * A Xolacer's profile as this person may open it: null while the chat is off, for
 * one who hasn't finished setting up, and when either of the two blocked the other.
 */
export async function xolacerOpenTo(
	ctx: QueryCtx,
	viewerId: Id<"emotional_profiles">,
	xolacerProfileId: Id<"emotional_profiles">
): Promise<Doc<"xolacer_profiles"> | null> {
	const xolacer = chatEnabled()
		? await getXolacerProfileByProfileId(ctx, xolacerProfileId)
		: null;
	if (!xolacer?.complete) {
		return null;
	}
	return viewerId !== xolacerProfileId &&
		(await loadPairBlocked(ctx, viewerId, xolacerProfileId))
		? null
		: xolacer;
}

/**
 * Whether this person has had a Xolacer chat on Stream, on either side of it. Only the accept
 * from before Chat v1 gives a row its `streamChannelId`.
 */
export async function hadStreamChat(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const asSeeker = ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) => q.eq("userProfileId", profileId));
	const asXolacer = ctx.db
		.query("xolacer_conversations")
		.withIndex("by_xolacer_and_status", (q) =>
			q.eq("xolacerProfileId", profileId)
		);
	for (const chats of [asSeeker, asXolacer]) {
		for await (const { streamChannelId } of chats) {
			if (streamChannelId !== undefined) {
				return true;
			}
		}
	}
	return false;
}

export async function findRating(
	ctx: QueryCtx,
	conversationId: Id<"xolacer_conversations">
) {
	return await ctx.db
		.query("conversation_ratings")
		.withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
		.unique();
}

export async function catalogAvatar(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
) {
	const prefs = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	const avatar = await ctx.db
		.query("avatars")
		.withIndex("by_key", (q) => q.eq("key", prefs?.avatarId ?? "default"))
		.unique();
	return avatar?.url;
}

/** The picture the other side of a Xolacer chat sees for this member. */
export async function memberAvatar(
	ctx: QueryCtx,
	member: Pick<Doc<"chat_members">, "profileId" | "role">
) {
	return member.role === "xolacer"
		? (await getXolacerProfileByProfileId(ctx, member.profileId))?.photoUrl
		: await catalogAvatar(ctx, member.profileId);
}
