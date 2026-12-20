/**
 * Refusals are returned, not thrown: a thrown error would roll back the try
 * the rate limiter just counted, and wrong guesses must count.
 */
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { grantGift } from "../credits/credits";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES, normalizeGiftCode } from "../lib/shared";
import { captureGiftEvent } from "./analytics";
import {
	giftedMonthRuns,
	isHeldFor,
	isStarting,
	isTrying,
	isWaiting,
	mustWait,
	needsStart,
	refundedBeforeItRan,
	startPlusMonth,
	waitPlusMonth,
} from "./plusMonth";
import { tellGiver } from "./push";

const refusalValidator = v.union(
	v.literal(ERROR_CODES.giftCodeUnknown),
	v.literal(ERROR_CODES.giftAlreadyClaimed),
	v.literal(ERROR_CODES.giftCancelled),
	v.literal(ERROR_CODES.giftOwn),
	v.literal(ERROR_CODES.rateLimited)
);
type Refusal = Infer<typeof refusalValidator>;

/**
 * What a gift gives, as whoever holds its code sees it, with the name and
 * note its giver signed it with, if any. Nothing else about them.
 */
export const giftViewValidator = v.object({
	credits: v.optional(v.number()),
	kind: v.union(v.literal("credits"), v.literal("plus_month")),
	name: v.optional(v.string()),
	note: v.optional(v.string()),
});

const outcomeValidator = v.union(
	v.object({
		claimed: v.boolean(),
		gift: giftViewValidator,
		ok: v.literal(true),
		starting: v.optional(v.literal(true)),
		waiting: v.optional(v.literal(true)),
	}),
	v.object({ code: refusalValidator, ok: v.literal(false) })
);

const refused = (code: Refusal) => ({ code, ok: false as const });

export const viewOf = (gift: Doc<"gifts">) => ({
	...(gift.credits !== undefined && { credits: gift.credits }),
	kind: gift.kind,
	...(gift.name !== undefined && { name: gift.name }),
	...(gift.note !== undefined && { note: gift.note }),
});

export async function giftByCode(ctx: QueryCtx, typed: string) {
	const code = normalizeGiftCode(typed);
	return code === undefined
		? null
		: await ctx.db
				.query("gifts")
				.withIndex("by_code", (q) => q.eq("code", code))
				.unique();
}

async function tryCode(ctx: MutationCtx, typed: string) {
	const { profile } = await requireAuth(ctx);
	const found = await findClaimable(ctx, profile, typed);
	if (!found.ok) {
		await captureGiftEvent(ctx, profile._id, {
			event: "gift_claim_refused",
			properties: { reason: found.code },
		});
		return found;
	}
	return { ...found, profile, waits: await waits(ctx, found, profile) };
}

async function findClaimable(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	typed: string
) {
	const profileId = profile._id;
	const { ok } = await rateLimiter.limit(ctx, "giftClaim", { key: profileId });
	if (!ok) {
		return refused(ERROR_CODES.rateLimited);
	}
	const gift = await giftByCode(ctx, typed);
	if (!gift) {
		return refused(ERROR_CODES.giftCodeUnknown);
	}
	if (gift.giverProfileId === profileId) {
		return refused(ERROR_CODES.giftOwn);
	}
	if (gift.status === "claimed") {
		if (gift.claimerProfileId !== profileId) {
			return refused(ERROR_CODES.giftAlreadyClaimed);
		}
		return refundedBeforeItRan(gift)
			? refused(ERROR_CODES.giftCancelled)
			: { claimed: true, gift, ok: true as const, profileId };
	}
	if (gift.status !== "unclaimed") {
		return refused(ERROR_CODES.giftCancelled);
	}
	if (gift.claimerProfileId && gift.claimerProfileId !== profileId) {
		return refused(ERROR_CODES.giftAlreadyClaimed);
	}
	return { claimed: false, gift, ok: true as const, profileId };
}

async function waits(
	ctx: QueryCtx,
	found: { claimed: boolean; gift: Doc<"gifts"> },
	profile: Doc<"emotional_profiles">
) {
	const { claimed, gift } = found;
	if (gift.kind !== "plus_month") {
		return false;
	}
	if (claimed) {
		return isWaiting(gift);
	}
	const now = Date.now();
	return isHeldFor(gift, profile._id, now)
		? await giftedMonthRuns(ctx, profile._id, now, gift._id)
		: await mustWait(ctx, profile, now);
}

/**
 * What the gift with this code gives, before the caller claims it, or why
 * they can't. A mutation, not a query, so each look counts as a try.
 */
export const preview = mutation({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		const found = await tryCode(ctx, code);
		if (!found.ok) {
			return found;
		}
		return {
			claimed: found.claimed,
			gift: viewOf(found.gift),
			ok: true as const,
			...(isStarting(found.gift) &&
				!needsStart(found.gift, Date.now()) && { starting: true as const }),
			...(found.waits && { waiting: true as const }),
		};
	},
	returns: outcomeValidator,
});

/**
 * Claims the gift with this code for the caller: a credit gift's credits
 * join their purchased credits. A gift they claimed before answers the same
 * and grants nothing more. A month of Plus for someone who has Plus (or
 * months already waiting) is theirs at once and waits its turn. Refused for
 * an unknown code, a gift someone else claimed, cancelled or refunded, or
 * the caller's own; the gift is then unchanged and nothing is granted.
 */
export const claim = mutation({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		const found = await tryCode(ctx, code);
		if (!found.ok) {
			return found;
		}
		const { gift, profile, profileId } = found;
		if (found.claimed || found.waits) {
			if (!found.claimed) {
				await waitPlusMonth(ctx, gift, profile, Date.now());
			}
			return {
				claimed: true,
				gift: viewOf(gift),
				ok: true as const,
				...(found.waits && { waiting: true as const }),
			};
		}
		if (gift.kind === "plus_month") {
			if (needsStart(gift, Date.now())) {
				await startPlusMonth(ctx, gift, profileId, Date.now());
			}
			return {
				claimed: false,
				gift: viewOf(gift),
				ok: true as const,
				starting: true as const,
			};
		}
		if (gift.credits === undefined) {
			throw new Error("[gifts] a credit gift without its credits");
		}
		await ctx.db.patch("gifts", gift._id, {
			claimedAt: Date.now(),
			claimerProfileId: profileId,
			status: "claimed",
		});
		await grantGift(ctx, {
			credits: gift.credits,
			giftId: gift._id,
			productId: gift.productId,
			profileId,
		});
		await captureGiftEvent(ctx, profileId, {
			event: "gift_claimed",
			properties: { kind: gift.kind },
		});
		await tellGiver(ctx, gift);
		return { claimed: true, gift: viewOf(gift), ok: true as const };
	},
	returns: outcomeValidator,
});

/**
 * How the caller's claim of this Plus month is going: "starting" while
 * RevenueCat grants it, "started" once it has, "waiting" while it waits for
 * their Plus to end. "not_started" for anything else, a gift someone else
 * holds or an unknown code included, so it tells nobody anything a claim
 * wouldn't.
 */
export const plusMonth = query({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		const { profile } = await requireAuth(ctx);
		const gift = await giftByCode(ctx, code);
		if (gift?.kind !== "plus_month" || gift.claimerProfileId !== profile._id) {
			return "not_started" as const;
		}
		if (isWaiting(gift)) {
			return "waiting" as const;
		}
		if (refundedBeforeItRan(gift)) {
			return "not_started" as const;
		}
		if (isTrying(gift)) {
			return "starting" as const;
		}
		return gift.status === "claimed"
			? ("started" as const)
			: ("not_started" as const);
	},
	returns: v.union(
		v.literal("starting"),
		v.literal("started"),
		v.literal("waiting"),
		v.literal("not_started")
	),
});
