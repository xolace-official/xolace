/**
 * When an event-anchored follow-up nudges (#1110, spec #1102).
 *
 * The workflow nudges on its fixed cadence (`lib/followUpCadence.ts`). A
 * follow-up anchored on an event nudges once instead: at 10:00 the morning
 * after the event where they are, put past their quiet window, and not at
 * all when that falls after the card's expiry. The rewrite plans it as it
 * anchors the card (`planEventNudge`); `nudgeAt` on the card says so, and
 * the cadence's nudges stand down for it. `followUps/nudge.ts` sends it.
 */

import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { followUpLifetimeMs } from "../lib/followUpCadence";
import { checkInDueAt, plusDays } from "../memory/eventPolicy";
import { quietWindowEndsAt } from "../outreach/quietWindow";

/** The local hour an anchored event's nudge goes, the morning after it. */
const EVENT_NUDGE_HOUR = 10;

type PlannedCard = Pick<
	Doc<"follow_up_cards">,
	"_id" | "createdAt" | "emotionalProfileId" | "nudgeAt" | "tier"
>;

/**
 * When a card expires if they never come back: the workflow's last step,
 * its tier's lifetime after the start.
 */
const expiresAt = (card: Pick<Doc<"follow_up_cards">, "createdAt" | "tier">) =>
	card.createdAt + followUpLifetimeMs(card.tier);

/** Whether a card's planned nudge goes: planned, and before its expiry. */
export const plannedNudgeGoes = (
	card: Pick<Doc<"follow_up_cards">, "createdAt" | "nudgeAt" | "tier">
): boolean => card.nudgeAt !== undefined && card.nudgeAt <= expiresAt(card);

/**
 * 10:00 the morning after `date` where they are (UTC without a time zone),
 * or the end of their quiet window when that hour falls inside it.
 */
async function morningAfter(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	date: string
): Promise<number> {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	const notifications = preferences?.notifications;
	const at = checkInDueAt(
		plusDays(date, 1),
		notifications?.timezone,
		EVENT_NUDGE_HOUR
	);
	return quietWindowEndsAt(notifications, at) ?? at;
}

/**
 * Plan an event-anchored card's one nudge for the morning after `date`, in
 * place of its cadence: as it is anchored, and again when the event's day
 * moves (`eventMove.moveEvent`). A plan past the card's expiry is kept, and sends
 * none. A plan it replaces stands down when it comes due.
 */
export async function planEventNudge(
	ctx: MutationCtx,
	card: PlannedCard,
	date: string
): Promise<void> {
	const at = await morningAfter(ctx, card.emotionalProfileId, date);
	if (card.nudgeAt === at) {
		return;
	}
	await ctx.db.patch("follow_up_cards", card._id, { nudgeAt: at });
	if (plannedNudgeGoes({ ...card, nudgeAt: at })) {
		await ctx.scheduler.runAt(at, internal.followUps.nudge.sendPlanned, {
			at,
			cardId: card._id,
		});
	}
}

/** A profile holds one pending follow-up at a time; this only bounds strays. */
const PENDING_CARDS_READ = 5;

/**
 * Plan the nudge of each pending event-anchored card again, from its
 * `anchorDate`: their time zone or quiet window changed, so the morning
 * after it falls elsewhere. A card without a plan (memory off gave it back
 * to its cadence) keeps none; the old plan stands down when it comes due
 * (`nudgeAt` no longer its time).
 */
export async function replanEventNudges(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const pending = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_status", (q) =>
			q.eq("emotionalProfileId", profileId).eq("status", "pending")
		)
		.take(PENDING_CARDS_READ);
	for (const card of pending) {
		if (
			card.anchorKind === "event" &&
			card.anchorDate &&
			card.nudgeAt !== undefined
		) {
			await planEventNudge(ctx, card, card.anchorDate);
		}
	}
}
