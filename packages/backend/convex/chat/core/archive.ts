import type { PaginationOptions } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { type Membership, membershipOf } from "./conversations";
import { hasNewsAfter, stateFor } from "./unread";

type ProfileId = Id<"emotional_profiles">;

/**
 * The chats a person took off their own list. `archivedAt` is there while one is archived: a
 * message from someone else takes it away as it is released (`countForOthers`), so nothing here
 * has to look at what was said since, and nothing held or blocked can show.
 */

const statesOf = (ctx: QueryCtx, profileId: ProfileId) =>
	ctx.db
		.query("chat_states")
		.withIndex("by_profile_and_archivedAt", (q) =>
			q.eq("profileId", profileId).gt("archivedAt", 0)
		)
		.order("desc");

/** Null for one they have since left. */
const membershipIn = (
	ctx: QueryCtx,
	{ conversationId, profileId }: Doc<"chat_states">
) => membershipOf(ctx, conversationId, profileId);

export async function archivedIdsOf(
	ctx: QueryCtx,
	profileId: ProfileId
): Promise<Set<Id<"chat_conversations">>> {
	const ids = new Set<Id<"chat_conversations">>();
	for await (const { conversationId } of statesOf(ctx, profileId)) {
		ids.add(conversationId);
	}
	return ids;
}

/** The last archived first: an order that nothing said in a chat can change. */
export async function archivedPageFor(
	ctx: QueryCtx,
	profileId: ProfileId,
	paginationOpts: PaginationOptions
) {
	const result = await statesOf(ctx, profileId).paginate(paginationOpts);
	const page: Membership[] = [];
	for (const state of result.page) {
		const membership = await membershipIn(ctx, state);
		if (membership) {
			page.push(membership);
		}
	}
	return { ...result, page };
}

/** As many as the pages hold, up to `most`. */
export async function countArchived(
	ctx: QueryCtx,
	profileId: ProfileId,
	most: number
): Promise<number> {
	let count = 0;
	for await (const state of statesOf(ctx, profileId)) {
		if (await membershipIn(ctx, state)) {
			count += 1;
		}
		if (count === most) {
			break;
		}
	}
	return count;
}

/**
 * One archived already keeps its place. One with a message they haven't seen (`hasNewsAfter`)
 * stays where it is: archived, nothing would say so. Undefined `seenItemId`: the phone didn't say.
 */
export async function archiveFor(
	ctx: MutationCtx,
	{ conversation, member }: Membership,
	{
		now,
		seenItemId,
	}: { now: number; seenItemId: Id<"chat_items"> | null | undefined }
): Promise<void> {
	const state = await stateFor(ctx, conversation._id, member.profileId);
	if (
		!state ||
		state.archivedAt !== undefined ||
		(seenItemId !== undefined && (await hasNewsAfter(ctx, state, seenItemId)))
	) {
		return;
	}
	await ctx.db.patch("chat_states", state._id, { archivedAt: now });
}

export async function unarchiveFor(
	ctx: MutationCtx,
	{ conversation, member }: Membership
): Promise<void> {
	const state = await stateFor(ctx, conversation._id, member.profileId);
	if (state?.archivedAt !== undefined) {
		await ctx.db.patch("chat_states", state._id, { archivedAt: undefined });
	}
}
