import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
	isCardWaiting,
	minReturnGapForTier,
	shouldEmitReturn,
} from "../lib/followUpCadence";

/**
 * Whose turn it is to be asked about: a session's own follow-up goes before the
 * check-in after a kit offer (#1251), when they open the app and on a nudge.
 */

const ACTIVE_CARDS_READ = 10;

/**
 * The session's follow-up card still open, newest first by status. An event
 * check-in's card is never it (#1249): only its own window, or the morning
 * after's card, closes one, so a new session's card leaves it open. Nor is the
 * check-in after a kit offer (#1251), which ends by its answer or lapse.
 */
export async function getActiveCardForProfile(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Doc<"follow_up_cards"> | null> {
	for (const status of ["pending", "ready", "shown"] as const) {
		const cards = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId).eq("status", status)
			)
			.order("desc")
			.take(ACTIVE_CARDS_READ);
		const card = cards.find(
			(c) => c.origin !== "event_check_in" && !c.stressExperiment
		);
		if (card) {
			return card;
		}
	}
	return null;
}

/** Pending, and past the gap that keeps it out of the same sitting. */
export const isDue = (card: Doc<"follow_up_cards">, now: number): boolean =>
	shouldEmitReturn({
		cardCreatedAt: card.createdAt,
		cardStatus: card.status,
		minGapMs: minReturnGapForTier(card.tier),
		now,
	});

/**
 * Due, or waiting on them: a kit offer's check-in stays behind it. One they
 * never opened stays `ready` for good, so once it's done waiting it holds
 * nothing up.
 */
export const goesFirst = (card: Doc<"follow_up_cards">, now: number): boolean =>
	isDue(card, now) || isCardWaiting(card, now);

/** Whether this is a kit offer's check-in with a session's follow-up ahead of it. */
export async function waitsItsTurn(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	now: number
): Promise<boolean> {
	if (!card.stressExperiment) {
		return false;
	}
	const own = await getActiveCardForProfile(ctx, card.emotionalProfileId);
	return own !== null && goesFirst(own, now);
}
