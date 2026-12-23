import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { deleteResponsesForCard } from "../followUpResponses";
import { ACTIVE_STATUSES } from "../followUps";
import { purgeNoteItems } from "../memory/items";
import { collapseCard } from "../outreach/telegram/checkIn";
import { cancelFollowUpWorkflow } from "./cadence";

// Batches inside the account deletion and retention jobs, among their other steps.
const BATCH_SIZE = 50;

/**
 * Deletes a card with its responses, its Telegram message, its workflow and
 * its credits; on a card opened without a session, also what its What helped?
 * words kept. A session's cascade takes those for a session's card.
 */
export async function purgeCard(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<void> {
	if (ACTIVE_STATUSES.has(card.status)) {
		await cancelFollowUpWorkflow(ctx, card.workflowId);
	}
	await collapseCard(ctx, card._id);
	await deleteResponsesForCard(ctx, card._id);
	const credits = await ctx.db
		.query("memory_outcome_events")
		.withIndex("by_cardId", (q) => q.eq("cardId", card._id))
		.collect();
	for (const credit of credits) {
		await ctx.db.delete("memory_outcome_events", credit._id);
	}
	if (card.sessionId === undefined) {
		await purgeNoteItems(ctx, card);
	}
	await ctx.db.delete("follow_up_cards", card._id);
}

/**
 * Account deletion: a batch of the person's cards, session or not; true while
 * more may be left. A card without a session has no session cascade to take it.
 */
export async function drainFollowUpCards(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<boolean> {
	const cards = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_created", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.take(BATCH_SIZE);
	for (const card of cards) {
		await purgeCard(ctx, card);
	}
	return cards.length === BATCH_SIZE;
}

/**
 * Retention: cards made before `cutoff` without a session; true while more
 * may be left. A session's cards go with it (`purgeSessions`).
 */
export async function purgeSessionlessCardsBefore(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	cutoff: number
): Promise<boolean> {
	const cards = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_session_created", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.eq("sessionId", undefined)
				.lt("createdAt", cutoff)
		)
		.take(BATCH_SIZE);
	for (const card of cards) {
		await purgeCard(ctx, card);
	}
	return cards.length === BATCH_SIZE;
}
