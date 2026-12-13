/**
 * A follow-up's nudge: what it says, on the workflow's cadence or at an
 * anchored event's planned time (#1110, spec #1102; when:
 * `followUps/nudgePlan.ts`).
 *
 * `sendPlanned` goes at `nudgeAt`, the morning after the event, so it asks
 * the after version. Sleeping workflows keep their args: only what their
 * nudge does changes (`followUps.sendFollowUpNudge` stands down for a card
 * with a plan). Memory off clears `nudgeAt`, giving the card back to its
 * cadence.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import {
	ACUTE_NUDGE_BODY,
	fallbackFollowUpCard,
} from "../ai/prompts/followUpCardWriter";
import { nudgeFirstLine } from "../outreach/telegram/copy";
import { cardTextOf } from "./anchors";
import { anchorVersion } from "./eventVersion";
import { planEventNudge } from "./nudgePlan";
import { cardTextIsPublic } from "./publicSurface";
import { heldAnchor } from "./rewrite";

/** A card's workflow nudges twice; this bounds the count read. */
const MAX_NUDGES_PER_CARD = 10;

/**
 * Plan a pending event-anchored card's nudge again from its `anchorDate`,
 * for when the event's day changes ("It got moved", #1111).
 */
export const replan = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (
			card?.status === "pending" &&
			card.anchorKind === "event" &&
			card.anchorDate !== undefined
		) {
			await planEventNudge(ctx, card, card.anchorDate);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * A card's planned nudge, at `at`: only while the card is pending and that
 * is still its plan (not moved since, nor cleared with memory off).
 */
export const sendPlanned = internalMutation({
	args: { at: v.number(), cardId: v.id("follow_up_cards") },
	handler: async (ctx, { at, cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (card?.status === "pending" && card.nudgeAt === at) {
			await nudgeCard(ctx, card);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Nudge a pending card through the outreach layer, which decides whether
 * and where (#764): the toggle, quiet window, escalation hold and channel
 * are all its gates. It asks what the app asks now: an anchor still held in
 * the version at hand (#1107), else `cardText` as written. The lock screen
 * isn't private (ADR 0005): an acute card sends a recency-anchored,
 * wound-free body, an escalation-derived or domain-naming card the tier's
 * generic line. The dedupe key counts the card's earlier nudges.
 */
export async function nudgeCard(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<void> {
	const version = await anchorVersion(ctx, card, Date.now());
	const anchor = await heldAnchor(ctx, card, version);
	let body =
		anchor.kind === "mirror" ? card.cardText : cardTextOf(card, version);
	if (card.tier === "acute") {
		body = ACUTE_NUDGE_BODY;
	} else if (!cardTextIsPublic(card)) {
		body = fallbackFollowUpCard(card.tier);
	}

	const earlier = await ctx.db
		.query("outreach")
		.withIndex("by_follow_up", (q) => q.eq("followUpId", card._id))
		.take(MAX_NUDGES_PER_CARD);
	await ctx.runMutation(internal.outreach.enqueue.enqueue, {
		content: { body },
		dedupeKey: `nudge:${card._id}:${earlier.length + 1}`,
		emotionalProfileId: card.emotionalProfileId,
		followUpId: card._id,
		intent: "nudge",
		provenance: { triggerReason: `follow_up_${card.tier}` },
		tier: card.tier,
		// Telegram's history outlives the lock screen: never the card text.
		variants: { telegram: { body: nudgeFirstLine(card.tier) } },
	});
}
