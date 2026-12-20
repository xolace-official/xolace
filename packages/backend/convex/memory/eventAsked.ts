import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import {
	anchorVersionValidator,
	saysHowItBraces,
	saysHowItWent,
} from "../followUps/anchors";
import { anchorVersion } from "../followUps/eventVersion";
import { calendarDay } from "./eventPolicy";
import { anchoredEvent, memoryAccess, timezoneOf } from "./gate";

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
				card.tier !== "acute"
			)
		) {
			return null;
		}
		const at = card.resolvedAt ?? Date.now();
		// How they brace is kept for the event's own day (#1249): an answer
		// given days before isn't "earlier today".
		const onTheDay =
			calendarDay(at, await timezoneOf(ctx, card.emotionalProfileId)) ===
			card.anchorDate;
		const asked =
			(version ?? (await anchorVersion(ctx, card, at))) === "after"
				? saysHowItWent(card.anchorKind, card.anchorAnswer) && "askedAfter"
				: onTheDay &&
					saysHowItBraces(card.anchorKind, card.anchorAnswer) &&
					"askedBefore";
		if (!asked) {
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
		const record = {
			answer: card.anchorAnswer,
			at,
			cardId,
			date: card.anchorDate,
		};
		await ctx.db.patch(
			"memory_items",
			event._id,
			asked === "askedAfter" ? { askedAfter: record } : { askedBefore: record }
		);
		return null;
	},
	returns: v.null(),
});
