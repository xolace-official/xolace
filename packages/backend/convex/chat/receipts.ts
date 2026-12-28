import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { preferencesRow } from "../preferences/row";
import { blockedOnStream } from "../xolacers/read";
import { blockedWithin } from "./core/blocks";
import { counterpartOf, type Membership } from "./core/conversations";
import { receiptOf } from "./core/unread";

/**
 * Read receipts are reciprocal: with either person's off, neither learns what the other
 * read. That is decided here, on the server, and an answer never says which of the two has
 * them off. A read is told only if both had them on as it was made (`receiptOrdinal`), so
 * neither can turn theirs on for a moment to see what was read meanwhile.
 */

/** Since when this person gives read receipts, or null while they don't. 0: they always have. */
async function givesReceiptsSince(
	ctx: QueryCtx | MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<number | null> {
	const chat = (await preferencesRow(ctx, profileId))?.chat;
	return (chat?.readReceipts ?? true) ? (chat?.readReceiptsSince ?? 0) : null;
}

/** Whether this person gives read receipts, and so may see others'. On until they turn it off. */
export const tellsReads = async (
	ctx: QueryCtx | MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> => (await givesReceiptsSince(ctx, profileId)) !== null;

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

/**
 * What this person has read may be told if it was released since this time, or never when null:
 * both have receipts on, and neither blocked. What they read this moment may be, however old it
 * is. A read that was `queued` on the phone may only be when both have had receipts on ever since
 * the message came, which is before it was read: so no phone's clock is asked, and it can't be
 * told by one of them turning theirs on since.
 */
export async function receiptsSince(
	ctx: MutationCtx,
	membership: Membership,
	queued: boolean
): Promise<number | null> {
	const them = await counterpartOf(ctx, membership);
	const mine = await givesReceiptsSince(ctx, membership.member.profileId);
	const theirs = them && (await givesReceiptsSince(ctx, them.profileId));
	if (
		mine === null ||
		theirs === null ||
		(await blockedWithin(ctx, membership)) ||
		(await blockedOnStream(ctx, membership.conversation._id))
	) {
		return null;
	}
	return queued ? Math.max(mine, theirs) : 0;
}
