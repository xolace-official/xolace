import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { followUpLifetimeMs } from "../lib/followUpCadence";
import { checkInDueAt, plusDays } from "../memory/eventPolicy";
import { quietWindowEndsAt } from "../outreach/quietWindow";

const EVENT_NUDGE_HOUR = 10;

type PlannedCard = Pick<
	Doc<"follow_up_cards">,
	"_id" | "createdAt" | "emotionalProfileId" | "nudgeAt" | "tier"
>;

const expiresAt = (card: Pick<Doc<"follow_up_cards">, "createdAt" | "tier">) =>
	card.createdAt + followUpLifetimeMs(card.tier);

export const plannedNudgeGoes = (
	card: Pick<Doc<"follow_up_cards">, "createdAt" | "nudgeAt" | "tier">
): boolean => card.nudgeAt !== undefined && card.nudgeAt <= expiresAt(card);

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

const PENDING_CARDS_READ = 5;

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
