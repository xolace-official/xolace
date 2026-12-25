import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { preferencesRow } from "../preferences/row";
import { counterpartOf, type Membership } from "./core/conversations";
import { receiptOf } from "./core/unread";

/**
 * Read receipts are reciprocal: with either person's off, neither learns what the other
 * read. That is decided here, on the server, and an answer never says which of the two has
 * them off. Turning them on again tells nothing by itself: a read made with them off
 * (past `receiptOrdinal`) is told once that person has the chat open again.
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
 * How far the other person of a one-to-one chat has read, in ordinals: never compare it with
 * `seq`. Ask `tellsReads` for the caller first; this asks it for the other person.
 */
export async function theirReadOrdinal(
	ctx: QueryCtx,
	membership: Membership
): Promise<number | undefined> {
	if (membership.conversation.kind !== "xolacer_chat") {
		return;
	}
	const them = await counterpartOf(ctx, membership);
	return them && (await tellsReads(ctx, them.profileId))
		? await receiptOf(ctx, them)
		: undefined;
}
