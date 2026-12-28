import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isAtOpenCap } from "../lib/conversationGating";
import { MAX_PENDING_REQUESTS } from "../lib/shared";
import { requestLapsed } from "./expiry";
import { countOpen, MAX_OPEN_CONVERSATIONS } from "./read";

const MAX_SEEKER_OPEN_CONVERSATIONS = 3;

type ProfileId = Id<"emotional_profiles">;

async function countOpenAsSeeker(ctx: QueryCtx, userProfileId: ProfileId) {
	const open = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) =>
			q.eq("userProfileId", userProfileId).eq("status", "open")
		)
		.take(MAX_SEEKER_OPEN_CONVERSATIONS);
	return open.length;
}

/** The most chats this person can have open on this side of them, once they have that many. */
export async function openLimitReached(
	ctx: QueryCtx,
	party: "seeker" | "xolacer",
	profileId: ProfileId
): Promise<number | null> {
	const [openCount, max] =
		party === "seeker"
			? [await countOpenAsSeeker(ctx, profileId), MAX_SEEKER_OPEN_CONVERSATIONS]
			: [await countOpen(ctx, profileId), MAX_OPEN_CONVERSATIONS];
	return isAtOpenCap(openCount, max) ? max : null;
}

/** The most requests this seeker can have waiting, once they have that many. */
export async function pendingLimitReached(
	ctx: QueryCtx,
	userProfileId: ProfileId,
	now: number
): Promise<number | null> {
	let waiting = 0;
	for await (const row of ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) =>
			q.eq("userProfileId", userProfileId).eq("status", "requested")
		)) {
		waiting += requestLapsed(row, now) ? 0 : 1;
		if (waiting === MAX_PENDING_REQUESTS) {
			return MAX_PENDING_REQUESTS;
		}
	}
	return null;
}
