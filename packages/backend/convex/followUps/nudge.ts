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
import { triedInPublic } from "../kits/triedWords";
import { anchoredEvent, memoryAccess } from "../memory/gate";
import { nudgeFirstLine } from "../outreach/telegram/copy";
import { cardTextOf } from "./anchors";
import { anchorVersion } from "./eventVersion";
import { plannedNudgeGoes } from "./nudgePlan";
import { cardTextIsPublic } from "./publicSurface";
import { heldAnchorWithItem } from "./rewrite";

const MAX_NUDGES_PER_CARD = 10;

const PENDING_CARDS_READ = 5;

export const sendPlanned = internalMutation({
	args: { at: v.number(), cardId: v.id("follow_up_cards") },
	handler: async (ctx, { at, cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (card?.status === "pending" && card.nudgeAt === at) {
			await nudgeCard(ctx, card, `nudge:${cardId}:planned:${at}`);
		}
		return null;
	},
	returns: v.null(),
});

export async function nudgeCard(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	dedupeKey?: string
): Promise<void> {
	const now = Date.now();
	const version = await anchorVersion(ctx, card, now);
	const { anchor, item } = await heldAnchorWithItem(ctx, card, now, version);
	let body =
		anchor.kind === "mirror" ? card.cardText : cardTextOf(card, version);
	if (card.tier === "acute") {
		body = ACUTE_NUDGE_BODY;
	} else if (!cardTextIsPublic(card)) {
		body = fallbackFollowUpCard(card.tier);
	} else if (card.stressExperiment && item) {
		body = await triedInPublic(ctx, item);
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
		variants: { telegram: { body: nudgeFirstLine(card.tier) } },
	});
}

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
