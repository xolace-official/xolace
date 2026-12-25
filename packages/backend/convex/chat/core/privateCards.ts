import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import type { Membership } from "./conversations";

type Item = Doc<"chat_items">;

/** Reads of the cards for one member's eyes only, which `givePrivateCard` (`timeline.ts`) writes. */

/** Whether this member was given a card of this kind in this conversation since then. */
export async function hadPrivateCard(
	ctx: QueryCtx,
	args: {
		conversationId: Id<"chat_conversations">;
		kind: NonNullable<Item["card"]>["kind"];
		profileId: Id<"emotional_profiles">;
		since: number;
	}
): Promise<boolean> {
	const cards = ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_and_seq", (q) =>
			q.eq("conversationId", args.conversationId).eq("audience", args.profileId)
		)
		.order("desc");
	for await (const { card, createdAt } of cards) {
		if (card?.kind === args.kind && createdAt > args.since) {
			return true;
		}
	}
	return false;
}

/** This member's private cards beside these items, a run of the timeline newest first. */
export async function privateCardsBeside(
	ctx: QueryCtx,
	{ conversation, member }: Membership,
	items: Item[]
): Promise<Item[]> {
	const [newest] = items;
	const oldest = items.at(-1);
	if (!(newest && oldest)) {
		return [];
	}
	return await ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_and_seq", (q) =>
			q
				.eq("conversationId", conversation._id)
				.eq("audience", member.profileId)
				.gte("seq", oldest.seq)
				.lte("seq", newest.seq)
		)
		.order("desc")
		.collect();
}
