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

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const GIFT_OFFER_LETTER_WINDOW_MS = 30 * MINUTE_MS;
export const GIFT_OFFER_PAID_FROM_MS = 3 * DAY_MS;
export const GIFT_OFFER_PAID_UNTIL_MS = 10 * DAY_MS;

export const GIFT_OFFER_PASSED_AFTER_MS = 10 * MINUTE_MS;

const RECENT_OFFERS = 50;
const RECENT_LETTERS = 5;
const RECENT_PACKS = 10;

const MOMENT_RANK: readonly GiftOfferMoment[] = [
	"letter_sent",
	"gifting_season",
	"paid_recently",
];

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
			candidates: MOMENT_RANK.filter((m) => open[m]),
			completedSessions: profile.sessionCount,
			dismissalCount: offers.filter(
				(o) =>
					o.dismissedAt !== undefined ||
					(o.openedAt === undefined &&
						now - o.shownAt >= GIFT_OFFER_PASSED_AFTER_MS)
			).length,
			holidayWindow: season?.holiday === true,
			lastShownAt: last?.shownAt ?? null,
			lastShownSessionId: last?.sessionId ?? null,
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

async function closeOffer(
	ctx: MutationCtx,
	offerId: Id<"gift_offers">,
	how: "openedAt" | "dismissedAt"
) {
	const { profile } = await requireAuth(ctx);
	const offer = await ctx.db.get("gift_offers", offerId);
	if (offer?.profileId !== profile._id) {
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
