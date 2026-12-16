/**
 * A follow-up's nudge: what it says, on the workflow's cadence or at an
 * anchored event's planned time (#1110, spec #1102; when:
 * `followUps/nudgePlan.ts`).
 *
 * `sendPlanned` goes at `nudgeAt`, the morning after the event, so it asks
 * the after version. Sleeping workflows keep their args: only what their
 * nudge does changes (`followUps.sendFollowUpNudge` stands down for a card
 * with a plan). Memory off clears `nudgeAt`, giving the card back to its
 * cadence. The day-after event check-in, at 09:00 that morning, stands down
 * for an event such a nudge asks about (`followUpNudgesAbout`), so they hear
 * about it once.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import {
	ACUTE_NUDGE_BODY,
	fallbackFollowUpCard,
} from "../ai/prompts/followUpCardWriter";
import { anchoredEvent, memoryAccess } from "../memory/gate";
import { nudgeFirstLine } from "../outreach/telegram/copy";
import { cardTextOf } from "./anchors";
import { anchorVersion } from "./eventVersion";
import { plannedNudgeGoes } from "./nudgePlan";
import { cardTextIsPublic } from "./publicSurface";
import { heldAnchor } from "./rewrite";

/** A card's workflow nudges twice; this bounds the count read. */
const MAX_NUDGES_PER_CARD = 10;

/** A profile holds one pending card at a time; this only bounds strays. */
const PENDING_CARDS_READ = 5;

/**
 * A card's planned nudge, at `at`: only while the card is pending and that
 * is still its plan (not moved since, nor cleared with memory off).
 */
export const sendPlanned = internalMutation({
	args: { at: v.number(), cardId: v.id("follow_up_cards") },
	handler: async (ctx, { at, cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		// One key per planned instant: preferences that went A → B → A left two
		// jobs for A's time, both still the plan, and only one may nudge.
		if (card?.status === "pending" && card.nudgeAt === at) {
			await nudgeCard(ctx, card, `nudge:${cardId}:planned:${at}`);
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
 * generic line. The dedupe key counts the card's earlier nudges, unless
 * the caller gives its own (a planned nudge's, `sendPlanned`).
 */
export async function nudgeCard(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	dedupeKey?: string
): Promise<void> {
	const now = Date.now();
	const version = await anchorVersion(ctx, card, now);
	const anchor = await heldAnchor(ctx, card, now, version);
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
		dedupeKey: dedupeKey ?? `nudge:${card._id}:${earlier.length + 1}`,
		emotionalProfileId: card.emotionalProfileId,
		followUpId: card._id,
		intent: "nudge",
		provenance: { triggerReason: `follow_up_${card.tier}` },
		tier: card.tier,
		// Telegram's history outlives the lock screen: never the card text.
		variants: { telegram: { body: nudgeFirstLine(card.tier) } },
	});
}

/**
 * Whether a pending follow-up asks them how this event went with its own
 * nudge the morning after `date`: anchored on it (any version of the item)
 * for that day, its anchor still held as `heldAnchor` holds it (the very
 * version its question was written from, in reach), and its planned nudge
 * going. The day-after event check-in stands down for it.
 */
export async function followUpNudgesAbout(
	ctx: QueryCtx,
	item: Pick<Doc<"memory_items">, "_id" | "chainId" | "emotionalProfileId">,
	date: string,
	now: number
): Promise<boolean> {
	const pending = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_status", (q) =>
			q
				.eq("emotionalProfileId", item.emotionalProfileId)
				.eq("status", "pending")
		)
		.take(PENDING_CARDS_READ);
	const asks = pending.filter(
		(card) =>
			card.anchorKind === "event" &&
			card.anchorDate === date &&
			plannedNudgeGoes(card)
	);
	if (!asks.length) {
		return false;
	}
	const access = await memoryAccess(ctx, item.emotionalProfileId, "followUp");
	const chain = item.chainId ?? item._id;
	for (const card of asks) {
		const held =
			card.anchorItemId &&
			(await anchoredEvent(ctx, access, card.anchorItemId, now));
		if (
			held &&
			held._id === card.anchorItemId &&
			(held.chainId ?? held._id) === chain
		) {
			return true;
		}
	}
	return false;
}
