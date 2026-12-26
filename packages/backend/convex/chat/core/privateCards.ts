import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";

type Item = Doc<"chat_items">;

/** Reads of the cards for one member's eyes only, which `givePrivateCard` (`timeline.ts`) writes. */

/** The card of this kind this member was last given in this conversation, if since then. */
export async function recentPrivateCard(
	ctx: QueryCtx,
	args: {
		conversationId: Id<"chat_conversations">;
		kind: NonNullable<Item["card"]>["kind"];
		profileId: Id<"emotional_profiles">;
		since: number;
	}
): Promise<Item["card"] | null> {
	const cards = ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_and_seq", (q) =>
			q.eq("conversationId", args.conversationId).eq("audience", args.profileId)
		)
		.order("desc");
	for await (const { card, createdAt } of cards) {
		if (card?.kind === args.kind && createdAt > args.since) {
			return card;
		}
	}
	return null;
}

/** Part of a timeline by `seq`: from `from`, up to but not including `before`. */
export interface Stretch {
	before: number;
	from: number;
}

/** This member's private cards in this stretch, newest first. */
export const privateCardsIn = (
	ctx: QueryCtx,
	{ conversation, member }: Membership,
	{ before, from }: Stretch
): Promise<Item[]> =>
	ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_and_seq", (q) =>
			q
				.eq("conversationId", conversation._id)
				.eq("audience", member.profileId)
				.gte("seq", from)
				.lt("seq", before)
		)
		.order("desc")
		.collect();
