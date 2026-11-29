import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { cardTextIsPublic } from "../followUps/publicSurface";
import { findWaitingCard } from "../followUps/waiting";
import { requireAuth } from "../lib/auth";
import { minReturnGapForTier, waitingSince } from "../lib/followUpCadence";
import { ACTION_WEIGHTS, localDayKey } from "../streaks/activityLog";
import { streakState } from "../streaks/state";

/**
 * The widget snapshot (#950): everything a home-screen widget may show for the
 * signed-in user. Widgets are a public surface, so this returns only what
 * ADR 0005 lets one show, already filtered here; the app turns it into the
 * widget's headline and quick action (`features/widgets/` in mobile).
 *
 * Each headline kind is one optional top-level key. Later kinds (a waiting
 * follow-up, a letter, an achievement, sparks, today's quote, the week) are
 * appended the same way: adding a key to `returns` is additive for every
 * shipped client. Never rename or remove one.
 *
 * Index-only and cheap: the app subscribes to it while open. It deliberately
 * doesn't reuse `profile.getSummary`, which also returns the user's words.
 */
export const get = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		return {
			followUp: await followUpSnapshot(ctx, profile, now),
			streak: await streakSnapshot(ctx, profile, now),
		};
	},
	returns: v.object({
		/**
		 * The follow-up waiting on the user, or null (#953). Its card text
		 * comes only when ADR 0005 lets a public surface show it
		 * (`cardTextIsPublic`); otherwise the widget says only that a check-in
		 * is waiting. The compounding domain never comes.
		 */
		followUp: v.union(
			v.null(),
			v.object({
				/** For the Check in deep link. */
				cardId: v.id("follow_up_cards"),
				cardText: v.optional(v.string()),
				/**
				 * From when the app would show it if opened: a still-pending card
				 * only once its tier's return gap has passed (`markReturn`), so the
				 * widget doesn't offer a check-in the app wouldn't open yet. A
				 * query doesn't re-run as the clock moves, so the app times it.
				 */
				waitingFrom: v.number(),
			})
		),
		streak: v.object({
			/** Freeze-aware live streak, the same number every surface shows. */
			current: v.number(),
			/** Lifetime local days showed up, gaps allowed; what shows at streak 0. */
			daysShowedUp: v.number(),
			/** The user's local today already counts toward the streak. */
			showedUpToday: v.boolean(),
			/** IANA timezone the local day is judged in. */
			timezone: v.string(),
		}),
	}),
});

/** Most activity_log rows one local day can hold: one per action type. */
const ROWS_PER_DAY = Object.keys(ACTION_WEIGHTS).length;

async function followUpSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	// Pending first, the same card `markReturn` picks (newest pending): a newer
	// session's card replaces the one already waiting.
	const pending = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_status", (q) =>
			q.eq("emotionalProfileId", profile._id).eq("status", "pending")
		)
		.order("desc")
		.first();
	const card = pending ?? (await findWaitingCard(ctx, profile._id, now));
	if (!card) {
		return null;
	}
	const waitingFrom =
		card.status === "pending"
			? card.createdAt + minReturnGapForTier(card.tier)
			: waitingSince(card);
	return cardTextIsPublic(card)
		? { cardId: card._id, cardText: card.cardText, waitingFrom }
		: { cardId: card._id, waitingFrom };
}

async function streakSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const state = await streakState(ctx, profile, now);
	const today = localDayKey(now, state.timezone);
	// A frozen or revived day never has a row, so it can't count as showed up.
	const todaysRows = await ctx.db
		.query("activity_log")
		.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
			q.eq("emotionalProfileId", profile._id).eq("dayKey", today)
		)
		.take(ROWS_PER_DAY);
	return {
		current: state.streak,
		daysShowedUp: profile.daysShowedUp ?? 0,
		showedUpToday: todaysRows.some((row) => ACTION_WEIGHTS[row.actionType] > 0),
		timezone: state.timezone,
	};
}
