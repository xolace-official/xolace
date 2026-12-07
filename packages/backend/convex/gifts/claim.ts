/**
 * Claiming a gift by its code (#1025, ADR 0009): whoever holds the code sees
 * what the gift is (`preview`), then claims it (`claim`). A credit gift's
 * credits arrive as the claimer's purchased credits, once per gift.
 *
 * Refusals are returned, not thrown: a thrown error would roll back the
 * try the rate limiter just counted, and wrong guesses must count, so codes
 * can't be brute-forced. Each refusal is its own `ERROR_CODES` value.
 *
 * Later: the giver's name and note (#1026), a month of Plus (#1028), the
 * giver's push on claim (#1032).
 */
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx, mutation } from "../_generated/server";
import { grantGift } from "../credits/credits";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES, normalizeGiftCode } from "../lib/shared";

/** Why a code can't be claimed by the caller. */
const refusalValidator = v.union(
	v.literal(ERROR_CODES.giftCodeUnknown),
	v.literal(ERROR_CODES.giftAlreadyClaimed),
	v.literal(ERROR_CODES.giftCancelled),
	v.literal(ERROR_CODES.giftOwn),
	v.literal(ERROR_CODES.rateLimited)
);
type Refusal = Infer<typeof refusalValidator>;

/** What a gift gives, as the claimer sees it. Nothing about its giver yet (#1026). */
const giftViewValidator = v.object({
	credits: v.optional(v.number()),
	kind: v.union(v.literal("credits"), v.literal("plus_month")),
});

const outcomeValidator = v.union(
	v.object({ gift: giftViewValidator, ok: v.literal(true) }),
	v.object({ code: refusalValidator, ok: v.literal(false) })
);

const refused = (code: Refusal) => ({ code, ok: false as const });

const viewOf = (gift: Doc<"gifts">) => ({
	...(gift.credits !== undefined && { credits: gift.credits }),
	kind: gift.kind,
});

/**
 * One counted try at a code: the caller, and the gift they may claim, or
 * why not. Counts before reading, so every try costs the same.
 */
async function tryCode(ctx: MutationCtx, typed: string) {
	const { profile } = await requireAuth(ctx);
	const { ok } = await rateLimiter.limit(ctx, "giftClaim", {
		key: profile._id,
	});
	if (!ok) {
		return refused(ERROR_CODES.rateLimited);
	}
	const code = normalizeGiftCode(typed);
	const gift =
		code === undefined
			? null
			: await ctx.db
					.query("gifts")
					.withIndex("by_code", (q) => q.eq("code", code))
					.unique();
	if (!gift) {
		return refused(ERROR_CODES.giftCodeUnknown);
	}
	if (gift.giverProfileId === profile._id) {
		return refused(ERROR_CODES.giftOwn);
	}
	if (gift.status === "claimed") {
		return refused(ERROR_CODES.giftAlreadyClaimed);
	}
	if (gift.status !== "unclaimed") {
		return refused(ERROR_CODES.giftCancelled);
	}
	return { gift, ok: true as const, profileId: profile._id };
}

/**
 * What the gift with this code gives, before the caller claims it, or why
 * they can't. A mutation, not a query, so each look counts as a try.
 */
export const preview = mutation({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		const found = await tryCode(ctx, code);
		return found.ok ? { gift: viewOf(found.gift), ok: true as const } : found;
	},
	returns: outcomeValidator,
});

/**
 * Claims the gift with this code for the caller: a credit gift's credits
 * join their purchased credits. Refused for an unknown code, a gift already
 * claimed (by anyone, the caller included), cancelled or refunded, or the
 * caller's own; the gift is then unchanged and nothing is granted.
 */
export const claim = mutation({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		const found = await tryCode(ctx, code);
		if (!found.ok) {
			return found;
		}
		const { gift, profileId } = found;
		if (gift.kind !== "credits" || gift.credits === undefined) {
			// No Plus-month gift is sold yet: #1028 claims them.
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
		// #1032 schedules the giver's "Your gift was claimed" push here.
		return { gift: viewOf(gift), ok: true as const };
	},
	returns: outcomeValidator,
});
