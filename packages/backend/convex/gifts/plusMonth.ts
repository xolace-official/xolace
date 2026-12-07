/**
 * Claiming a month of Plus as a free user (#1028, ADR 0009): a RevenueCat
 * promotional grant of the Plus entitlement on the claimer's customer, so
 * the app (which reads Plus from RevenueCat) and the server's Plus check
 * (the mirrored entitlement, once RevenueCat's webhook lands) both see it.
 * The entitlement-activated hook then tops allotted credits up to the Plus
 * allotment, as for any Plus.
 *
 * The claim holds the gift for its claimer and schedules the grant; the
 * gift reads as claimed only once RevenueCat has granted it. A failed
 * grant is retried with backoff, always with the same end, so RevenueCat
 * ignores a repeat of a grant it applied but whose answer was lost. After
 * the last try the gift stays held, still unclaimed, and the claimer's next
 * claim starts a new run for the same month, so RevenueCat ignores it if an
 * earlier try was applied after all. A try that never answered (its action
 * died) is started again by the next claim once it's long overdue.
 *
 * Someone who already has Plus, or a gifted month running, is refused for
 * now (`gift_plus_active`) and the gift stays claimable: #1029 saves the
 * month to start when their Plus ends.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { grantPromotionalEntitlement } from "../credits/storePurchases";
import { hasPremium, PLUS_ENTITLEMENT_ID } from "../lib/premium";
import { captureGiftEvent } from "./analytics";

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
/**
 * Waits before each retry of a failed grant. With the first try, five in
 * all over about an hour and a quarter; then the run stops.
 */
const RETRY_DELAYS_MS = [
	30 * SECOND_MS,
	2 * MINUTE_MS,
	10 * MINUTE_MS,
	HOUR_MS,
] as const;

/** One calendar month after `ms`, in UTC; the 31st falls back to the month's last day. */
export function oneMonthAfter(ms: number): number {
	const d = new Date(ms);
	const year = d.getUTCFullYear();
	const month = d.getUTCMonth() + 1;
	const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
	return Date.UTC(
		year,
		month,
		Math.min(d.getUTCDate(), lastDay),
		d.getUTCHours(),
		d.getUTCMinutes(),
		d.getUTCSeconds(),
		d.getUTCMilliseconds()
	);
}

/** Longer than any action runs: a try this overdue never answered. */
const OVERDUE_MS = 15 * MINUTE_MS;

/** A Plus month held for its claimer while RevenueCat grants it. */
export const isStarting = (gift: Doc<"gifts">) =>
	gift.status === "unclaimed" && gift.plusGrant?.state === "trying";

/**
 * A month `profileId` claimed that hasn't started and hasn't ended: being
 * granted, or stopped. Theirs to claim again, whatever RevenueCat says.
 */
export const isHeldFor = (
	gift: Doc<"gifts">,
	profileId: Id<"emotional_profiles">,
	now: number
) =>
	gift.status === "unclaimed" &&
	gift.claimerProfileId === profileId &&
	gift.plusGrant !== undefined &&
	gift.plusGrant.endsAt > now;

/**
 * Whether a claim (re)starts the grant: nobody's granting it, its run
 * stopped, or its try is long overdue. A retry while it's going starts nothing.
 */
export const needsStart = (gift: Doc<"gifts">, now: number) =>
	!(isStarting(gift) && gift.plusGrant) ||
	now > gift.plusGrant.nextTryAt + OVERDUE_MS;

/**
 * Whether `profileId` has Plus now, or a gifted month granted or being
 * granted that hasn't ended: a new month would run alongside it.
 */
export async function hasPlusOrGiftedMonth(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<boolean> {
	if (await hasPremium(ctx, profile)) {
		return true;
	}
	const claimed = await ctx.db
		.query("gifts")
		.withIndex("by_claimerProfileId", (q) =>
			q.eq("claimerProfileId", profile._id)
		)
		.collect();
	return claimed.some(
		({ plusGrant }) =>
			plusGrant !== undefined &&
			plusGrant.state !== "stopped" &&
			plusGrant.endsAt > now
	);
}

/**
 * Holds a Plus-month gift for `profileId` and schedules its grant: a month
 * from now, or from their first claim when it's already held for them (a
 * stopped or overdue run), so an earlier grant RevenueCat applied matches.
 */
export async function startPlusMonth(
	ctx: MutationCtx,
	gift: Doc<"gifts">,
	profileId: Id<"emotional_profiles">,
	now: number
) {
	const endsAt =
		isHeldFor(gift, profileId, now) && gift.plusGrant
			? gift.plusGrant.endsAt
			: oneMonthAfter(now);
	await ctx.db.patch("gifts", gift._id, {
		claimerProfileId: profileId,
		plusGrant: { attempts: 0, endsAt, nextTryAt: now, state: "trying" },
	});
	await ctx.scheduler.runAfter(0, internal.gifts.plusMonth.grant, {
		giftId: gift._id,
	});
}

/** Who a grant is for and when it ends, while its gift is being granted. */
export const target = internalQuery({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		return gift && isStarting(gift) && gift.claimerProfileId && gift.plusGrant
			? { endsAt: gift.plusGrant.endsAt, profileId: gift.claimerProfileId }
			: null;
	},
	returns: v.union(
		v.null(),
		v.object({ endsAt: v.number(), profileId: v.id("emotional_profiles") })
	),
});

/** One try at RevenueCat's promotional grant for a gift being granted. */
export const grant = internalAction({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const due = await ctx.runQuery(internal.gifts.plusMonth.target, {
			giftId,
		});
		if (!due) {
			return null;
		}
		try {
			await grantPromotionalEntitlement(
				due.profileId,
				PLUS_ENTITLEMENT_ID,
				due.endsAt
			);
		} catch (error) {
			console.error("[gifts] Plus month grant failed", error);
			await ctx.runMutation(internal.gifts.plusMonth.failed, { giftId });
			return null;
		}
		await ctx.runMutation(internal.gifts.plusMonth.granted, { giftId });
		return null;
	},
	returns: v.null(),
});

/** RevenueCat granted it: the gift is claimed. Once, however often it's called. */
export const granted = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		if (
			!(gift && isStarting(gift) && gift.claimerProfileId && gift.plusGrant)
		) {
			return null;
		}
		await ctx.db.patch("gifts", giftId, {
			claimedAt: Date.now(),
			plusGrant: { ...gift.plusGrant, state: "granted" },
			status: "claimed",
		});
		await captureGiftEvent(ctx, gift.claimerProfileId, {
			event: "gift_claimed",
			properties: { kind: gift.kind },
		});
		// #1032 schedules the giver's "Your gift was claimed" push here.
		return null;
	},
	returns: v.null(),
});

/** A try failed: retry after the next wait, or stop the run after the last. */
export const failed = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		if (!(gift && isStarting(gift) && gift.plusGrant)) {
			return null;
		}
		const attempts = gift.plusGrant.attempts + 1;
		const wait = RETRY_DELAYS_MS[attempts - 1];
		await ctx.db.patch("gifts", giftId, {
			plusGrant: {
				...gift.plusGrant,
				attempts,
				nextTryAt: Date.now() + (wait ?? 0),
				state: wait === undefined ? "stopped" : "trying",
			},
		});
		if (wait !== undefined) {
			await ctx.scheduler.runAfter(wait, internal.gifts.plusMonth.grant, {
				giftId,
			});
		}
		return null;
	},
	returns: v.null(),
});
