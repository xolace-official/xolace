/**
 * The asked mark (#1107, spec #1102): a follow-up anchored on an upcoming
 * event, answered after its day ("It went well", "Mixed", "It was hard"),
 * marks the event as asked about with that answer. The gate's coming-up
 * block then tells the mirror, Talk and Telegram how it went, so they build
 * on it and don't ask again (`memory/gate.ts`, `comingUp`). An answer to the
 * before version marks nothing: they still ask once it has passed. Nor does
 * an after-answer given while the event's day is not yet over where they
 * are (a stale or wrong client): it can't say how it went.
 */
import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { anchorVersionValidator, saysHowItWent } from "../followUps/anchors";
import { anchorVersion } from "../followUps/eventVersion";
import { anchoredEvent, memoryAccess } from "./gate";

/**
 * Mark a follow-up's anchored event as asked, from its answer. Scheduled by
 * `resolveCardCore`, in its own transaction so it can't fail the answer.
 * Reads the event through the gate: gone, forgotten or memory off, nothing.
 */
export const markAsked = internalMutation({
	args: {
		cardId: v.id("follow_up_cards"),
		// The version answered, as `resolveCardCore` decided it. Calls
		// scheduled before it was passed read it from `resolvedAt` here.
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
