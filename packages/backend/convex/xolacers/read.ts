import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { blockedBetween, hasBlocked } from "../chat/core/blocks";
import { membershipOf } from "../chat/core/conversations";
import { flippedAt } from "../chat/core/cutover";
import { chatLive } from "../chat/live";
import { isBanned } from "../chat/moderation/restrictions";
import {
	isAtOpenCap,
	isBlocked,
	isPairBlocked,
} from "../lib/conversationGating";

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

type Row = Doc<"xolacer_conversations">;
/** A chat that builds on Stream can be shown: they know nothing of the other kind. */
type RowOfTwo = Row & {
	closedReason?: Exclude<Row["closedReason"], "account_deleted">;
};

/** Neither of them deleted their account, as far as this chat has heard (`accountDeletion.ts`). */
export const hasBoth = (row: Row): row is RowOfTwo =>
	row.userDeletedAt === undefined && row.xolacerDeletedAt === undefined;

export const MAX_OPEN_CONVERSATIONS = 8;

const MIN_RATINGS_TO_DISPLAY = 3;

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

/** Whose side of a pair's chat this is, whether or not they still have it. */
export function roleIn(
	row: Doc<"xolacer_conversations">,
	profileId: string
): "user" | "xolacer" | null {
	if (row.userProfileId === profileId) {
		return "user";
	}
	return row.xolacerProfileId === profileId ? "xolacer" : null;
}

/**
 * The same, for what may be shown or done: null too for a Xolacer the chat was taken from
 * (`takeAccess`), or whose seeker blocked them before there was one to take. A request waiting in it
 * is theirs to answer all the same: only their yes gives the chat back. So is one they ended by
 * blocking the seeker, which took it from both before Chat v1 first went on (`takeChats`).
 */
export async function sideOf(
	ctx: QueryCtx,
	row: Doc<"xolacer_conversations">,
	profileId: Id<"emotional_profiles">
) {
	const role = roleIn(row, profileId);
	if (role !== "xolacer" || row.status === "requested") {
		return role;
	}
	const { closedReason, conversationId, userProfileId } = row;
	if (
		isBlocked(closedReason) &&
		(await hasBlocked(ctx, profileId, userProfileId))
	) {
		return role;
	}
	const has = conversationId
		? await membershipOf(ctx, conversationId, profileId)
		: !(
				isBlocked(closedReason) &&
				(await hasBlocked(ctx, userProfileId, profileId))
			);
	return has ? role : null;
}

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

/** The pair's row of a conversation in the core. */
export const rowOf = (
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<Doc<"xolacer_conversations"> | null> =>
	ctx.db
		.query("xolacer_conversations")
		.withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
		.unique();

/**
 * Whether the two talked on Stream before Chat v1 first went on, which this chat can't show.
 * Neither `streamChannelId` nor when the row was made moves, and a second accept moves `acceptedAt`.
 */
export async function talkedBeforeFlip(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<boolean> {
	const row = await rowOf(ctx, conversationId);
	return (
		row?.streamChannelId !== undefined &&
		row._creationTime < ((await flippedAt(ctx)) ?? Number.POSITIVE_INFINITY)
	);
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

/**
 * Whether a block on Stream ended this chat, which it did without a word in the core: it closed one
 * of the two rows a pair can have, and nobody recorded who made it (`docs/plan/chat-v1.md` §5.1).
 * The other row can still be open or resting, and its chat is over all the same. To both it reads
 * as any chat that ended.
 */
export async function blockedOnStream(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<boolean> {
	const row = await rowOf(ctx, conversationId);
	return (
		row !== null &&
		(await loadPairBlocked(ctx, row.userProfileId, row.xolacerProfileId))
	);
}

/** `blockedOnStream` for a whole list: everyone this person has a blocked chat with, either way round. */
export async function blockedOnStreamWith(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<ReadonlySet<Id<"emotional_profiles">>> {
	const blocked = new Set<Id<"emotional_profiles">>();
	const asSeeker = ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_closedReason", (q) =>
			q.eq("userProfileId", profileId).eq("closedReason", "blocked")
		);
	for await (const { xolacerProfileId } of asSeeker) {
		blocked.add(xolacerProfileId);
	}
	const asXolacer = ctx.db
		.query("xolacer_conversations")
		.withIndex("by_xolacer_and_closedReason", (q) =>
			q.eq("xolacerProfileId", profileId).eq("closedReason", "blocked")
		);
	for await (const { userProfileId } of asXolacer) {
		blocked.add(userProfileId);
	}
	return blocked;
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

/** Kept from being found or asked until staff have looked (`pause.ts`). They aren't told. */
export const isPaused = (xolacer: Doc<"xolacer_profiles"> | null) =>
	xolacer?.moderationPausedAt !== undefined;

/**
 * A Xolacer's profile as this person may open it: null while the chat is off, for
 * one who hasn't finished setting up, when either of the two blocked the other, and for one whom
 * Xolace banned from chat.
 */
export async function xolacerOpenTo(
	ctx: QueryCtx,
	viewerId: Id<"emotional_profiles">,
	xolacerProfileId: Id<"emotional_profiles">
): Promise<Doc<"xolacer_profiles"> | null> {
	const xolacer = chatEnabled()
		? await getXolacerProfileByProfileId(ctx, xolacerProfileId)
		: null;
	if (
		!xolacer?.complete ||
		// With Chat v1 off, builds on Stream are told what they always were.
		(chatLive() && (await isBanned(ctx, xolacerProfileId)))
	) {
		return null;
	}
	return viewerId !== xolacerProfileId &&
		((await loadPairBlocked(ctx, viewerId, xolacerProfileId)) ||
			// Before the two had a chat for it to end.
			(await blockedBetween(ctx, viewerId, xolacerProfileId)))
		? null
		: xolacer;
}

/**
 * Whether this person has a Xolacer chat from Stream among theirs, on either side of it. One they
 * can't open here doesn't count, since the intro says that their chats are here: one not carried
 * over (`chat/backfill.ts`), and one that was taken from them.
 */
export async function hasStreamChat(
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
		for await (const { conversationId, streamChannelId } of chats) {
			if (
				streamChannelId !== undefined &&
				conversationId &&
				(await membershipOf(ctx, conversationId, profileId))
			) {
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
