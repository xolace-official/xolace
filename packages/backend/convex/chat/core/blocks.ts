import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { counterpartOf, type Membership, placeInLists } from "./conversations";
import { stateFor } from "./unread";

type ProfileId = Id<"emotional_profiles">;

/** Whether the first of the two blocked the other. */
export const hasBlocked = async (
	ctx: QueryCtx,
	blocker: ProfileId,
	blocked: ProfileId
) =>
	(await ctx.db
		.query("chat_blocks")
		.withIndex("by_blocker_and_blocked", (q) =>
			q.eq("blockerProfileId", blocker).eq("blockedProfileId", blocked)
		)
		.first()) !== null;

/** Whether either of the two blocked the other. */
export const blockedBetween = async (
	ctx: QueryCtx,
	one: ProfileId,
	other: ProfileId
): Promise<boolean> =>
	(await hasBlocked(ctx, one, other)) || (await hasBlocked(ctx, other, one));

/** `blockedBetween` for a whole list: everyone this person blocked, or who blocked them. */
export async function blockedWith(
	ctx: QueryCtx,
	profileId: ProfileId
): Promise<ReadonlySet<ProfileId>> {
	const others = new Set<ProfileId>();
	const theirs = ctx.db
		.query("chat_blocks")
		.withIndex("by_blocker_and_blocked", (q) =>
			q.eq("blockerProfileId", profileId)
		);
	for await (const { blockedProfileId } of theirs) {
		others.add(blockedProfileId);
	}
	const ofThem = ctx.db
		.query("chat_blocks")
		.withIndex("by_blocked_and_blocker", (q) =>
			q.eq("blockedProfileId", profileId)
		);
	for await (const { blockerProfileId } of ofThem) {
		if (blockerProfileId) {
			others.add(blockerProfileId);
		}
	}
	return others;
}

/** Whether this member and anyone else in the conversation blocked one another. */
export async function blockedWithin(
	ctx: QueryCtx,
	{ conversation, member }: Membership
): Promise<boolean> {
	for await (const other of ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversation._id)
		)) {
		if (
			other._id !== member._id &&
			(await blockedBetween(ctx, member.profileId, other.profileId))
		) {
			return true;
		}
	}
	return false;
}

/** Whether this member blocked the other person. Only they may be told. */
export async function blockedByThem(
	ctx: QueryCtx,
	membership: Membership
): Promise<boolean> {
	const other = await counterpartOf(ctx, membership);
	return (
		other !== null &&
		(await hasBlocked(ctx, membership.member.profileId, other.profileId))
	);
}

/** Records that one blocked the other, which nothing undoes. False when they had already. */
export async function addBlock(
	ctx: MutationCtx,
	{
		blocked,
		blocker,
		now,
	}: { blocked: ProfileId; blocker: ProfileId; now: number }
): Promise<boolean> {
	if (await hasBlocked(ctx, blocker, blocked)) {
		return false;
	}
	await ctx.db.insert("chat_blocks", {
		blockedProfileId: blocked,
		blockerProfileId: blocker,
		createdAt: now,
	});
	return true;
}

/**
 * Takes a conversation from one of its members: from here on it answers them as it answers
 * someone who was never in it, but for a report (`takenByBlock`). The others go on reading.
 */
export async function takeAccess(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">,
	profileId: ProfileId
): Promise<void> {
	const member = await ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();
	if (!member || member.access === "none") {
		return;
	}
	await ctx.db.patch("chat_members", member._id, { access: "none" });
	const state = await stateFor(ctx, conversationId, profileId);
	if (state?.archivedAt !== undefined) {
		// Left in, it would take a place in a page of their archive and show as a gap there.
		await ctx.db.patch("chat_states", state._id, { archivedAt: undefined });
	}
	await placeInLists(ctx, conversationId);
}

/**
 * A conversation as the member sees it whom the other's block took it from: they can't read it any
 * more, and can still report what they read there. Null for anyone else, a member who reads it too.
 */
export async function takenByBlock(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	profileId: ProfileId
): Promise<Membership | null> {
	const conversation = await ctx.db.get("chat_conversations", conversationId);
	const member = await ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();
	if (
		!(conversation && member?.state === "active" && member.access === "none")
	) {
		return null;
	}
	const membership = { conversation, member };
	const other = await counterpartOf(ctx, membership);
	return other && (await hasBlocked(ctx, other.profileId, profileId))
		? membership
		: null;
}
