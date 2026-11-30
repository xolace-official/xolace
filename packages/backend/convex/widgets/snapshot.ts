import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { badgeArt, badgeArtValidator } from "../achievements/art";
import { findAchievement } from "../achievements/catalog";
import { cardTextIsPublic } from "../followUps/publicSurface";
import { findWaitingCard } from "../followUps/waiting";
import { letterProfileOf } from "../letters/profiles";
import { requireAuth } from "../lib/auth";
import {
	followUpLifetimeMs,
	minReturnGapForTier,
	WAITING_CARD_LIFETIME_MS,
	waitingSince,
} from "../lib/followUpCadence";
import { ACTION_WEIGHTS, localDayKey } from "../streaks/activityLog";
import { streakState } from "../streaks/state";

/**
 * The widget snapshot (#950): everything a home-screen widget may show for the
 * signed-in user. Widgets are a public surface, so this returns only what
 * ADR 0005 lets one show, already filtered here; the app turns it into the
 * widget's headline and quick action (`features/widgets/` in mobile).
 *
 * Each headline kind is one top-level key: a waiting follow-up (#953), an
 * unopened letter and a new achievement (#954), the streak. Later ones
 * (sparks, today's quote, the week) are appended the same way: adding a key
 * to `returns` is additive for every shipped client. Never rename or remove
 * one.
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
			achievement: await achievementSnapshot(ctx, profile),
			followUp: await followUpSnapshot(ctx, profile, now),
			letter: await letterSnapshot(ctx, profile),
			streak: await streakSnapshot(ctx, profile, now),
		};
	},
	returns: v.object({
		/**
		 * The newest badge earned live that the app's unlock moment hasn't
		 * shown yet, or null (#954). Its title and art may show (ADR 0005).
		 */
		achievement: v.union(
			v.null(),
			v.object({
				/** Permanent catalog id. */
				achievementId: v.string(),
				art: badgeArtValidator,
				id: v.id("user_achievements"),
				title: v.string(),
			})
		),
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
				/**
				 * When it stops waiting unanswered (#954): a pending card when its
				 * workflow would expire it (started with the card, so this can be a
				 * few seconds early), a ready or shown card 3 days into its wait.
				 * The app times this too.
				 */
				waitingUntil: v.number(),
			})
		),
		/**
		 * The received letter waiting to be opened, or null (#954). Only that
		 * one is there and its id for the Read it link: never its words
		 * (ADR 0005 allows a letter's presence on a public surface).
		 */
		letter: v.union(v.null(), v.object({ letterId: v.id("letters") })),
		streak: v.object({
			/** Freeze-aware live streak, the same number every surface shows. */
			current: v.number(),
			/** Lifetime local days showed up, gaps allowed; what shows at streak 0. */
			daysShowedUp: v.number(),
			/**
			 * If today ends without showing up, a streak freeze keeps the
			 * streak: one is still on hand after any days it already bridges
			 * (#954). The widget's midnight entry keeps the streak then.
			 */
			freezeCoversToday: v.boolean(),
			/** The user's local today already counts toward the streak. */
			showedUpToday: v.boolean(),
			/** IANA timezone the local day is judged in. */
			timezone: v.string(),
		}),
	}),
});

/**
 * Unseen live badges read to find the newest. Several rarely land unseen at
 * once (the unlock moment lists 10), and a week on they fold quiet.
 */
const UNSEEN_CANDIDATES = 20;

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
	const stillPending = card.status === "pending";
	const waitingFrom = stillPending
		? card.createdAt + minReturnGapForTier(card.tier)
		: waitingSince(card);
	const waitingUntil = stillPending
		? card.createdAt + followUpLifetimeMs(card.tier)
		: waitingSince(card) + WAITING_CARD_LIFETIME_MS;
	// Two literals, not a spread, so the type reads `cardText?: string`.
	return cardTextIsPublic(card)
		? { cardId: card._id, cardText: card.cardText, waitingFrom, waitingUntil }
		: { cardId: card._id, waitingFrom, waitingUntil };
}

/**
 * The badge the unlock moment (`achievements.unlock.unseen`) would show last:
 * live, not yet seen, known to the catalog, newest earned.
 */
async function achievementSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">
) {
	const rows = await ctx.db
		.query("user_achievements")
		.withIndex(
			"by_emotionalProfileId_and_source_and_seenAt_and_pushedAt",
			(q) =>
				q
					.eq("emotionalProfileId", profile._id)
					.eq("source", "live")
					.eq("seenAt", undefined)
		)
		.take(UNSEEN_CANDIDATES);
	let newest: {
		row: Doc<"user_achievements">;
		artKey: string;
		title: string;
	} | null = null;
	for (const row of rows) {
		const achievement = findAchievement(row.achievementId);
		if (achievement && (!newest || row.earnedAt > newest.row.earnedAt)) {
			newest = { artKey: achievement.artKey, row, title: achievement.title };
		}
	}
	if (!newest) {
		return null;
	}
	return {
		achievementId: newest.row.achievementId,
		art: await badgeArt(ctx, newest.artKey),
		id: newest.row._id,
		title: newest.title,
	};
}

/**
 * The letter in the user's one unopened slot, as the app's letters status
 * shows it: only while receiving is on, and never one already opened, hidden
 * or reported (each also frees the slot; this holds if one ever didn't).
 */
async function letterSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">
) {
	const row = await letterProfileOf(ctx, profile._id);
	if (row?.optIn !== "yes" || !row.unopenedLetterId) {
		return null;
	}
	const letter = await ctx.db.get("letters", row.unopenedLetterId);
	const unopened =
		letter?.recipientProfileId === profile._id &&
		letter.openedAt === undefined &&
		letter.hiddenAt === undefined &&
		letter.reportedAt === undefined;
	return unopened ? { letterId: letter._id } : null;
}

async function streakSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const state = await streakState(ctx, profile, now);
	const today = localDayKey(now, state.timezone);
	// A frozen or revived day never has a row, so it can't count as showed up.
	// lastShowedUpDay is set only by a row that counted, and outlives the rows
	// a data wipe deletes, so a day that counted before a wipe still does.
	const todaysRows = await ctx.db
		.query("activity_log")
		.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
			q.eq("emotionalProfileId", profile._id).eq("dayKey", today)
		)
		.take(ROWS_PER_DAY);
	return {
		current: state.streak,
		daysShowedUp: profile.daysShowedUp ?? 0,
		// `freezes` is what's left after bridging the missed days up to today.
		freezeCoversToday: state.streak > 0 && state.freezes > 0,
		showedUpToday:
			profile.lastShowedUpDay === today ||
			todaysRows.some((row) => ACTION_WEIGHTS[row.actionType] > 0),
		timezone: state.timezone,
	};
}
