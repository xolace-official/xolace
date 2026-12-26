import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { preferencesRow } from "../preferences/row";
import { blockedWithin } from "./core/blocks";
import { counterpartOf, type Membership } from "./core/conversations";
import { receiptOf } from "./core/unread";

/**
 * Read receipts are reciprocal: with either person's off, neither learns what the other
 * read. That is decided here, on the server, and an answer never says which of the two has
 * them off. A read is told only if both had them on as it was made (`receiptOrdinal`), so
 * neither can turn theirs on for a moment to see what was read meanwhile.
 */

/** Whether this person gives read receipts, and so may see others'. On until they turn it off. */
export async function tellsReads(
	ctx: QueryCtx | MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const preferences = await preferencesRow(ctx, profileId);
	return preferences?.chat?.readReceipts ?? true;
}

/**
 * What read receipts tell this person: ask it, for one of their chats, how far the other
 * person has read, in ordinals (never compare it with `seq`). Undefined when either has them
 * off, or nothing was read. The caller's own setting is read once, for a whole list of chats.
 */
export async function receiptsFor(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<(membership: Membership) => Promise<number | undefined>> {
	const theyTell = await tellsReads(ctx, profileId);
	return async (membership) => {
		if (!theyTell || membership.conversation.kind !== "xolacer_chat") {
			return;
		}
		const them = await counterpartOf(ctx, membership);
		return them && (await tellsReads(ctx, them.profileId))
			? await receiptOf(ctx, them)
			: undefined;
	};
}

/** Whether what this person reads now may ever be told: both have receipts on, and neither blocked. */
export async function givesReceipt(
	ctx: MutationCtx,
	membership: Membership
): Promise<boolean> {
	const them = await counterpartOf(ctx, membership);
	return (
		them !== null &&
		(await tellsReads(ctx, membership.member.profileId)) &&
		(await tellsReads(ctx, them.profileId)) &&
		!(await blockedWithin(ctx, membership))
	);
}
