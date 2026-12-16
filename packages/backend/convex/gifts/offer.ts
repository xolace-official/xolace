import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { ageStatusValidator } from "../age/ageStatus";
import { effectiveAgeStatus, userLocalDay } from "../age/status";
import { requireAuth } from "../lib/auth";
import { safeguardActiveOn } from "../lib/offerSafeguard";
import { PLUS_ENTITLEMENT_ID } from "../lib/premium";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { revenuecat } from "../revenuecat";
import { captureGiftEvent } from "./analytics";
import {
	type GiftOfferMoment,
	giftingSeasonOn,
	giftingSeasonValidator,
	giftOfferMomentValidator,
} from "./offerSeasons";

/**
 * The gift offer's server facts (#1035): Xolace inviting the user, inside
 * the app, to give a gift. The app decides with `chooseGiftOffer`, sharing
 * the Plus offer's budget; this says what the decision needs and records each
 * show and dismissal on the account, so a reinstall forgets neither. The
 * server sends `gift_offer_shown`; the app sends the taps (opened,
 * dismissed), as `.agents/rules/analytics.md` splits them.
 *
 * Never outreach: nothing here schedules, pushes, emails or messages, and no
 * outreach intent names it (`offer.test.ts` holds both).
 */

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** "Just after" sending a letter: back from the letter to Today or Letters. */
export const GIFT_OFFER_LETTER_WINDOW_MS = 30 * MINUTE_MS;
/**
 * `paid_recently` opens three days after Plus started or a pack was bought,
 * once they've used what they paid for, never in the same breath as paying.
 * It closes a week later: tied to that purchase, and long enough for someone
 * who opens the app a few times a week to meet it.
 */
export const GIFT_OFFER_PAID_FROM_MS = 3 * DAY_MS;
export const GIFT_OFFER_PAID_UNTIL_MS = 10 * DAY_MS;

/**
 * Longer than the card ever stays on screen (a few seconds): a show not
 * opened by then was passed over, a dismissal, even when the app closed
 * before it could record one.
 */
export const GIFT_OFFER_PASSED_AFTER_MS = 10 * MINUTE_MS;

/** A gift offer shows at most every 30 days, so this many rows is years of them. */
const RECENT_OFFERS = 50;
const RECENT_LETTERS = 5;
/** Packs bought, refunded or claimed recently: enough to find the latest one kept. */
const RECENT_PACKS = 10;

/** The order moments are offered in when several are open at once. */
const MOMENT_RANK: readonly GiftOfferMoment[] = [
	"letter_sent",
	"gifting_season",
	"paid_recently",
];

/** Their newest sessions, the one in play first. */
async function recentSessions(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	count: number
) {
	return await ctx.db
		.query("sessions")
		.withIndex("by_profile_time", (q) => q.eq("emotionalProfileId", profileId))
		.order("desc")
		.take(count);
}

/** Their latest gift offer: the Plus offer reads its session, to share one budget. */
export async function lastGiftOffer(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
) {
	return await ctx.db
		.query("gift_offers")
		.withIndex("by_profileId_and_shownAt", (q) => q.eq("profileId", profileId))
		.order("desc")
		.first();
}

async function recentOffers(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
) {
	return await ctx.db
		.query("gift_offers")
		.withIndex("by_profileId_and_shownAt", (q) => q.eq("profileId", profileId))
		.order("desc")
		.take(RECENT_OFFERS);
}

/** When they last sent a letter that wasn't held back by the check. */
async function lastLetterSentAt(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<number | null> {
	const letters = await ctx.db
		.query("letters")
		.withIndex("by_sender_created", (q) => q.eq("senderProfileId", profileId))
		.order("desc")
		.take(RECENT_LETTERS);
	return letters.find((l) => l.status !== "held")?.createdAt ?? null;
}

/**
 * When they last paid: a credit pack they bought that wasn't refunded,
 * however it was recorded (the store webhook, or the app checking their
 * purchases first: `source: "claim"` is that check, not a gift; credit
 * gifts they claim write no pack grant), or a paid Plus subscription's first start. Never a
 * renewal: without RevenueCat's original purchase date, only a first period
 * counts. Plus that is gifted or granted by staff (RevenueCat's promotional
 * store or period), a free trial, or refunded isn't paying.
 */
async function lastPaidAt(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">
): Promise<number | null> {
	const grants = await ctx.db
		.query("credit_pack_grants")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profile._id)
		)
		.order("desc")
		.take(RECENT_PACKS);
	let packAt: number | null = null;
	for (const grant of grants) {
		const refund = await ctx.db
			.query("credit_pack_refunds")
			.withIndex("by_transactionId", (q) =>
				q.eq("transactionId", grant.transactionId)
			)
			.first();
		if (refund === null) {
			packAt = grant.grantedAt;
			break;
		}
	}
	const subscriptions = await revenuecat.getActiveSubscriptions(ctx, {
		appUserId: profile._id,
	});
	const plusStarts = subscriptions.flatMap((s) => {
		const paid =
			s.store !== "PROMOTIONAL" &&
			s.periodType !== "PROMOTIONAL" &&
			s.periodType !== "TRIAL" &&
			s.refundedAtMs === undefined &&
			s.entitlementIds?.includes(PLUS_ENTITLEMENT_ID) === true;
		const start =
			s.originalPurchasedAtMs ??
			(s.renewalNumber === 1 ? s.purchasedAtMs : undefined);
		return paid && start !== undefined ? [start] : [];
	});
	const times = [...plusStarts, ...(packAt === null ? [] : [packAt])];
	return times.length === 0 ? null : Math.max(...times);
}

type Signed = Awaited<ReturnType<typeof requireAuth>>;

/**
 * The moments open now, and the season in play. `context` sends them to the
 * app; `shown` asks again, so a show is recorded only at a moment still open.
 */
async function openMoments(
	ctx: QueryCtx,
	{ profile, user }: Signed,
	offers: Doc<"gift_offers">[],
	now: number
) {
	const last = offers.at(0) ?? null;
	const shownSince = (at: number) => last !== null && last.shownAt >= at;

	const season = giftingSeasonOn(
		await userLocalDay(ctx, { profile, user }, now)
	);
	const letterAt = await lastLetterSentAt(ctx, profile._id);
	const paidAt = await lastPaidAt(ctx, profile);

	const open: Record<GiftOfferMoment, boolean> = {
		gifting_season:
			season !== null && !offers.some((o) => o.seasonKey === season.key),
		letter_sent:
			letterAt !== null &&
			now - letterAt < GIFT_OFFER_LETTER_WINDOW_MS &&
			!shownSince(letterAt),
		paid_recently:
			paidAt !== null &&
			now - paidAt >= GIFT_OFFER_PAID_FROM_MS &&
			now - paidAt < GIFT_OFFER_PAID_UNTIL_MS &&
			!shownSince(paidAt),
	};
	return { open, season };
}

export const context = query({
	args: {
		// The client's clock, by the hour and its local midnight: the moments,
		// the season and the 30-day maths count from it. Builds before it omit it.
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const signed = await requireAuth(ctx);
		const { profile, user } = signed;
		const now = clientNow(args.now);

		const sessions = await recentSessions(ctx, profile._id, 2);
		const offers = await recentOffers(ctx, profile._id);
		const last = offers.at(0) ?? null;
		const { open, season } = await openMoments(ctx, signed, offers, now);

		return {
			ageStatus: await effectiveAgeStatus(ctx, { profile, user }, now),
			/** The moments open now, best first. */
			candidates: MOMENT_RANK.filter((m) => open[m]),
			completedSessions: profile.sessionCount,
			dismissalCount: offers.filter(
				(o) =>
					o.dismissedAt !== undefined ||
					(o.openedAt === undefined &&
						now - o.shownAt >= GIFT_OFFER_PASSED_AFTER_MS)
			).length,
			/** The December holidays: two dismissals don't stop the offer here. */
			holidayWindow: season?.holiday === true,
			lastShownAt: last?.shownAt ?? null,
			lastShownSessionId: last?.sessionId ?? null,
			/** The time it was read at (the client's `now`), for the 30-day maths. */
			now,
			previousSessionId: sessions.at(1)?._id ?? null,
			safeguardActive: safeguardActiveOn(sessions.at(0)),
			season: season?.season ?? null,
			sessionId: sessions.at(0)?._id ?? null,
		};
	},
	returns: v.object({
		ageStatus: ageStatusValidator,
		candidates: v.array(giftOfferMomentValidator),
		completedSessions: v.number(),
		dismissalCount: v.number(),
		holidayWindow: v.boolean(),
		lastShownAt: v.union(v.number(), v.null()),
		lastShownSessionId: v.union(v.id("sessions"), v.null()),
		now: v.number(),
		previousSessionId: v.union(v.id("sessions"), v.null()),
		safeguardActive: v.boolean(),
		season: v.union(giftingSeasonValidator, v.null()),
		sessionId: v.union(v.id("sessions"), v.null()),
	}),
});

/**
 * The app is about to show the gift offer at `moment`. Records the show and
 * returns it, to close it with, or returns null and records nothing when the
 * offer may not show now: the moment has passed (another device showed it,
 * or the window closed while the app waited), a safeguard is active in the
 * session in play, or they aren't known to be an adult. The app shows the
 * card only once this returns a show.
 */
export const shown = mutation({
	args: { moment: giftOfferMomentValidator },
	handler: async (ctx, { moment }) => {
		const signed = await requireAuth(ctx);
		const { profile, user } = signed;
		const now = Date.now();
		const [latest] = await recentSessions(ctx, profile._id, 1);
		const offers = await recentOffers(ctx, profile._id);
		const { open, season } = await openMoments(ctx, signed, offers, now);
		if (
			!open[moment] ||
			safeguardActiveOn(latest) ||
			(await effectiveAgeStatus(ctx, { profile, user }, now)) !== "adult"
		) {
			return null;
		}
		const offerId = await ctx.db.insert("gift_offers", {
			moment,
			profileId: profile._id,
			...(moment === "gifting_season" && season
				? { seasonKey: season.key }
				: {}),
			...(latest ? { sessionId: latest._id } : {}),
			shownAt: now,
		});
		await captureGiftEvent(ctx, profile._id, {
			event: "gift_offer_shown",
			properties: { moment },
		});
		return offerId;
	},
	returns: v.union(v.id("gift_offers"), v.null()),
});

/**
 * Close one of their own offers, once: a tap opened it, or it went without
 * one. The first close stands, so a late dismissal never undoes an open.
 */
async function closeOffer(
	ctx: MutationCtx,
	offerId: Id<"gift_offers">,
	how: "openedAt" | "dismissedAt"
) {
	const { profile } = await requireAuth(ctx);
	const offer = await ctx.db.get("gift_offers", offerId);
	if (offer?.profileId !== profile._id) {
		// The app only closes offers it showed; nothing to react to.
		throw new Error("No such gift offer");
	}
	if (offer.openedAt === undefined && offer.dismissedAt === undefined) {
		await ctx.db.patch("gift_offers", offerId, { [how]: Date.now() });
	}
	return null;
}

/** They tapped the offer and the give screen opened. Not a dismissal. */
export const opened = mutation({
	args: { offerId: v.id("gift_offers") },
	handler: (ctx, { offerId }) => closeOffer(ctx, offerId, "openedAt"),
	returns: v.null(),
});

/** The offer went without a tap: one of the two dismissals that stop it. */
export const dismissed = mutation({
	args: { offerId: v.id("gift_offers") },
	handler: (ctx, { offerId }) => closeOffer(ctx, offerId, "dismissedAt"),
	returns: v.null(),
});
