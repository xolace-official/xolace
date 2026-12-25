import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";

type ProfileId = Id<"emotional_profiles">;

const hasBlocked = async (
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
			((await hasBlocked(ctx, member.profileId, other.profileId)) ||
				(await hasBlocked(ctx, other.profileId, member.profileId)))
		) {
			return true;
		}
	}
	return false;
}
