/**
 * Claiming a gift by its code (#1025, ADR 0009): whoever holds the code sees
 * what the gift is (`preview`), then claims it (`claim`). A credit gift's
 * credits arrive as the claimer's purchased credits, once per gift.
 *
 * Refusals are returned, not thrown: a thrown error would roll back the
 * try the rate limiter just counted, and wrong guesses must count, so codes
 * can't be brute-forced. Each refusal is its own `ERROR_CODES` value. A gift
 * the caller already claimed answers `claimed: true` instead of a refusal,
 * so a claim retried after its answer was lost reads as theirs.
 *
 * The giver's name and note show when they signed it (#1026). Later: a
 * month of Plus (#1028), the giver's push on claim (#1032).
 */
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { grantGift } from "../credits/credits";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES, normalizeGiftCode } from "../lib/shared";
import { captureGiftEvent } from "./analytics";

/** Why a code can't be claimed by the caller. */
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
 * note its giver signed it with, if any (#1026). Nothing else about them.
 */
export const giftViewValidator = v.object({
	credits: v.optional(v.number()),
	kind: v.union(v.literal("credits"), v.literal("plus_month")),
	name: v.optional(v.string()),
	note: v.optional(v.string()),
});

const outcomeValidator = v.union(
	// `claimed`: the gift is the caller's, claimed now or before.
	v.object({
		claimed: v.boolean(),
		gift: giftViewValidator,
		ok: v.literal(true),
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

/** The gift with this code as someone typed it, or null (malformed too). */
export async function giftByCode(ctx: QueryCtx, typed: string) {
	const code = normalizeGiftCode(typed);
	return code === undefined
		? null
		: await ctx.db
				.query("gifts")
				.withIndex("by_code", (q) => q.eq("code", code))
				.unique();
}

/**
 * One counted try at a code: the caller, and the gift they may claim (or
 * claimed already), or why not. Counts before reading, so every try costs
 * the same; a refusal is captured here.
 */
async function tryCode(ctx: MutationCtx, typed: string) {
	const { profile } = await requireAuth(ctx);
	const found = await findClaimable(ctx, profile._id, typed);
	if (!found.ok) {
		await captureGiftEvent(ctx, profile._id, {
			event: "gift_claim_refused",
			properties: { reason: found.code },
		});
	}
	return found;
}

async function findClaimable(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	typed: string
) {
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
		return gift.claimerProfileId === profileId
			? { claimed: true, gift, ok: true as const, profileId }
			: refused(ERROR_CODES.giftAlreadyClaimed);
	}
	if (gift.status !== "unclaimed") {
		return refused(ERROR_CODES.giftCancelled);
	}
	return { claimed: false, gift, ok: true as const, profileId };
}

/**
 * What the gift with this code gives, before the caller claims it, or why
 * they can't. A mutation, not a query, so each look counts as a try.
 */
export const preview = mutation({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		const found = await tryCode(ctx, code);
		return found.ok
			? { claimed: found.claimed, gift: viewOf(found.gift), ok: true as const }
			: found;
	},
	returns: outcomeValidator,
});

/**
 * Claims the gift with this code for the caller: a credit gift's credits
 * join their purchased credits. A gift they claimed before answers the same
 * and grants nothing more. Refused for an unknown code, a gift someone else
 * claimed, cancelled or refunded, or the caller's own; the gift is then
 * unchanged and nothing is granted.
 */
export const claim = mutation({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		const found = await tryCode(ctx, code);
		if (!found.ok) {
			return found;
		}
		const { gift, profileId } = found;
		if (found.claimed) {
			return { claimed: true, gift: viewOf(gift), ok: true as const };
		}
		if (gift.kind !== "credits" || gift.credits === undefined) {
			// No Plus-month gift is sold yet: #1028 claims them. Unreachable
			// until then (this throw would roll back the try's count).
			throw new Error("[gifts] only credit gifts can be claimed");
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
		// #1032 schedules the giver's "Your gift was claimed" push here.
		return { claimed: true, gift: viewOf(gift), ok: true as const };
	},
	returns: outcomeValidator,
});
