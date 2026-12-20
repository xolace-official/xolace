import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { anchorVersionValidator, saysHowItWent } from "../followUps/anchors";
import { anchorVersion } from "../followUps/eventVersion";
import { anchoredEvent, memoryAccess } from "./gate";

export const markAsked = internalMutation({
	args: {
		cardId: v.id("follow_up_cards"),
		version: v.optional(anchorVersionValidator),
	},
	handler: async (ctx, { cardId, version }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (
			!(
				card?.anchorItemId &&
				card.anchorDate &&
				card.anchorAnswer &&
				card.tier !== "acute" &&
				saysHowItWent(card.anchorKind, card.anchorAnswer)
			)
		) {
			return null;
		}
		const at = card.resolvedAt ?? Date.now();
		if ((version ?? (await anchorVersion(ctx, card, at))) !== "after") {
			return null;
		}
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		const event = await anchoredEvent(
			ctx,
			access,
			card.anchorItemId,
			Date.now()
		);
		if (!event) {
			return null;
		}
		await ctx.db.patch("memory_items", event._id, {
			askedAfter: {
				answer: card.anchorAnswer,
				at,
				cardId,
				date: card.anchorDate,
			},
		});
		return null;
	},
	returns: v.null(),
});
