import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { isMisplaced, type NewMember, placeInLists } from "./conversations";
import { flippedAt } from "./cutover";
import { stateFor } from "./unread";

type Member = Doc<"chat_members">;

/** What the row says now of its conversation, and of each person's own list. */
interface Now {
	lastItemAt: number;
	/** None: the switch is on, though its time isn't written yet. */
	members: (Pick<NewMember, "archivedAt" | "nameShown" | "profileId"> &
		Pick<Member, "access">)[];
}

/**
 * What an old build has done since the conversation was made, which the core isn't told of: when
 * they last talked, who archived it, who has it in their list, and the names they go by. What they
 * did in the new chat stands: the time only goes forward, and once the switch has been on, the
 * rest is as they left it there.
 */
async function missedIn(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	{ lastItemAt, members }: Now
) {
	const conversation = await ctx.db.get("chat_conversations", conversationId);
	const missed = {
		archived: [] as Pick<Doc<"chat_states">, "_id" | "archivedAt">[],
		lastItemAt:
			conversation && lastItemAt > conversation.lastItemAt
				? lastItemAt
				: undefined,
		members: [] as Pick<Member, "_id" | "access" | "nameShown">[],
	};
	if (!conversation || (await flippedAt(ctx)) !== null) {
		return missed;
	}
	for (const { access, archivedAt, nameShown, profileId } of members) {
		const member = await ctx.db
			.query("chat_members")
			.withIndex("by_conversation_and_profile", (q) =>
				q.eq("conversationId", conversationId).eq("profileId", profileId)
			)
			.unique();
		if (
			member &&
			(member.access !== access || member.nameShown !== nameShown)
		) {
			missed.members.push({ _id: member._id, access, nameShown });
		}
		const state = await stateFor(ctx, conversationId, profileId);
		if (state && state.archivedAt !== archivedAt) {
			missed.archived.push({ _id: state._id, archivedAt });
		}
	}
	return missed;
}

/** Whether `catchUp` would change anything. */
export async function isBehind(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	now: Now
): Promise<boolean> {
	const { archived, lastItemAt, members } = await missedIn(
		ctx,
		conversationId,
		now
	);
	return (
		lastItemAt !== undefined ||
		archived.length > 0 ||
		members.length > 0 ||
		// A state from before each person's own list was ordered by it.
		(await isMisplaced(ctx, conversationId))
	);
}

/** Brings a conversation up to what an old build has done since it was made. */
export async function catchUp(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">,
	now: Now
): Promise<void> {
	const { archived, lastItemAt, members } = await missedIn(
		ctx,
		conversationId,
		now
	);
	if (lastItemAt !== undefined) {
		await ctx.db.patch("chat_conversations", conversationId, { lastItemAt });
	}
	for (const { _id, ...member } of members) {
		await ctx.db.patch("chat_members", _id, member);
	}
	for (const { _id, archivedAt } of archived) {
		await ctx.db.patch("chat_states", _id, { archivedAt });
	}
	await placeInLists(ctx, conversationId);
}
