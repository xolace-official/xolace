import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { badgeArt, badgeArtValidator } from "../achievements/art";
import { findAchievement } from "../achievements/catalog";
import { quoteDay } from "../dailyQuotes/day";
import { cardTextIsPublic } from "../followUps/publicSurface";
import { heldCardText } from "../followUps/rewrite";
import { findWaitingCard } from "../followUps/waiting";
import { letterProfileOf } from "../letters/profiles";
import { requireAuth } from "../lib/auth";
import {
	followUpLifetimeMs,
	minReturnGapForTier,
	WAITING_CARD_LIFETIME_MS,
	waitingSince,
} from "../lib/followUpCadence";
import { hasPremium } from "../lib/premium";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { localDayKey, showedUpWeek } from "../streaks/activityLog";
import { streakState } from "../streaks/state";

const quoteTextValidator = v.object({ text: v.string() });

/**
 * The widget snapshot: everything a home-screen widget may show for the
 * signed-in user. Widgets are a public surface, so this returns only what
 * ADR 0005 lets one show, already filtered here; the app turns it into the
 * widget's headline and quick action (`features/widgets/` in mobile).
 *
 * Each headline kind is one top-level key: a waiting follow-up, an
 * unopened letter and a new achievement, the streak; then what a
 * pinned widget shows: sparks, today's quote, and Plus status; then
 * the large widget's week. Later ones are appended the same way:
 * adding a key to `returns` is additive for every shipped client. Never
 * rename or remove one.
 */
export const get = query({
	args: {
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const now = clientNow(args.now);
		const plus = await hasPremium(ctx, profile);
		const { streak, week } = await showingUpSnapshot(ctx, profile, now);
		return {
			achievement: await achievementSnapshot(ctx, profile),
			followUp: await followUpSnapshot(ctx, profile, now),
			letter: await letterSnapshot(ctx, profile),
			plus,
			quote: await quoteSnapshot(ctx, profile, plus, now),
			sparks: await sparksSnapshot(ctx, profile),
			streak,
			week,
		};
	},
	returns: v.object({
		/**
		 * The newest badge earned live that the app's unlock moment hasn't
		 * shown yet, or null. Its title and art may show (ADR 0005).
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
		 * The follow-up waiting on the user, or null. Its card text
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
				 * When it stops waiting unanswered: a pending card when its
				 * workflow would expire it (started with the card, so this can be a
				 * few seconds early), a ready or shown card 3 days into its wait.
				 * The app times this too.
				 */
				waitingUntil: v.number(),
			})
		),
		/**
		 * The received letter waiting to be opened, or null. Only that
		 * one is there and its id for the Read it link: never its words
		 * (ADR 0005 allows a letter's presence on a public surface).
		 */
		letter: v.union(v.null(), v.object({ letterId: v.id("letters") })),
		/**
		 * Whether the user has Xolace+, so the widget follows a
		 * subscribe, cancel or restore through the normal sync.
		 */
		plus: v.boolean(),
		/**
		 * Today's quotes, for a widget pinned to today's quote: the
		 * curated one, and the personal session quote only with Plus (null
		 * otherwise, even when one was written). ADR 0005 lets a personal
		 * quote's words show on a public surface. Each is null until today's
		 * is picked; "today" is the quote's UTC day, as in the app.
		 */
		quote: v.object({
			curated: v.union(v.null(), quoteTextValidator),
			personal: v.union(v.null(), quoteTextValidator),
		}),
		/**
		 * For a widget pinned to sparks and the latest badge: the spark
		 * balance (what's left to spend) and the newest badge earned, seen or
		 * not, or null before any the catalog knows. ADR 0005 lets both show.
		 */
		sparks: v.object({
			balance: v.number(),
			latestBadge: v.union(
				v.null(),
				v.object({
					/** Permanent catalog id. */
					achievementId: v.string(),
					title: v.string(),
				})
			),
		}),
		streak: v.object({
			/** Freeze-aware live streak, the same number every surface shows. */
			current: v.number(),
			/** Lifetime local days showed up, gaps allowed; what shows at streak 0. */
			daysShowedUp: v.number(),
			/**
			 * If today ends without showing up, a streak freeze keeps the
			 * streak: one is still on hand after any days it already bridges
			 *. The widget's midnight entry keeps the streak then.
			 */
			freezeCoversToday: v.boolean(),
			/** The user's local today already counts toward the streak. */
			showedUpToday: v.boolean(),
			/** IANA timezone the local day is judged in. */
			timezone: v.string(),
		}),
		/**
		 * The last 7 local days, oldest first, ending with today, each
		 * showed up or not, for the large "your week" widget. Today's agrees
		 * with `streak.showedUpToday`; a day a freeze or revive covered is not
		 * one showed up. Everyone gets it: whether the widget draws it or its
		 * locked state is `plus`'s to say. Judged in `streak.timezone`.
		 */
		week: v.array(v.object({ dayKey: v.string(), showedUp: v.boolean() })),
	}),
});

const UNSEEN_CANDIDATES = 20;

const LATEST_CANDIDATES = 10;

/** One is a kit offer's check-in at most; any more are sessions' or events'. */
const PENDING_CANDIDATES = 2;

async function followUpSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const pending = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_status", (q) =>
			q.eq("emotionalProfileId", profile._id).eq("status", "pending")
		)
		.order("desc")
		.take(PENDING_CANDIDATES);
	// The check-in after a kit offer (#1251) comes back last, as on opening the app.
	const card =
		pending.find((c) => !c.stressExperiment) ??
		(await findWaitingCard(ctx, profile._id, now)) ??
		pending[0];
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
	return cardTextIsPublic(card)
		? {
				cardId: card._id,
				cardText: await heldCardText(ctx, card, now),
				waitingFrom,
				waitingUntil,
			}
		: { cardId: card._id, waitingFrom, waitingUntil };
}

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

async function quoteSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	plus: boolean,
	now: number
) {
	const date = quoteDay(now);
	const today = (type: Doc<"daily_quotes">["type"]) =>
		ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date_type", (q) =>
				q
					.eq("emotionalProfileId", profile._id)
					.eq("date", date)
					.eq("type", type)
			)
			.first();
	const curated = await today("curated");
	const personal = plus ? await today("session") : null;
	return {
		curated: curated ? { text: curated.text } : null,
		personal: personal ? { text: personal.text } : null,
	};
}

async function sparksSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">
) {
	const rows = await ctx.db
		.query("user_achievements")
		.withIndex("by_emotionalProfileId_and_earnedAt", (q) =>
			q.eq("emotionalProfileId", profile._id)
		)
		.order("desc")
		.take(LATEST_CANDIDATES);
	const latest = rows.find((r) => findAchievement(r.achievementId));
	const title = latest && findAchievement(latest.achievementId)?.title;
	return {
		balance: profile.sparkBalance ?? 0,
		latestBadge:
			latest && title ? { achievementId: latest.achievementId, title } : null,
	};
}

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

async function showingUpSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const state = await streakState(ctx, profile, now);
	const today = localDayKey(now, state.timezone);
	const week = (await showedUpWeek(ctx, profile._id, today)).map((day) => ({
		dayKey: day.dayKey,
		showedUp: day.showedUp || day.dayKey === profile.lastShowedUpDay,
	}));
	return {
		streak: {
			current: state.streak,
			daysShowedUp: profile.daysShowedUp ?? 0,
			freezeCoversToday: state.streak > 0 && state.freezes > 0,
			showedUpToday: week.at(-1)?.showedUp ?? false,
			timezone: state.timezone,
		},
		week,
	};
}
