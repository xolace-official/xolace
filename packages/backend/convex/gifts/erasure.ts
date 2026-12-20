import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";

export const GIFT_ERASE_BATCH = 100;

export async function drainGiftsGiven(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const gifts = await ctx.db
		.query("gifts")
		.withIndex("by_giverProfileId", (q) => q.eq("giverProfileId", profileId))
		.take(GIFT_ERASE_BATCH);
	for (const g of gifts) {
		await ctx.db.patch("gifts", g._id, {
			giverProfileId: undefined,
			name: undefined,
			note: undefined,
		});
	}
	return gifts.length === GIFT_ERASE_BATCH;
}

type PlusGrant = Doc<"gifts">["plusGrant"];

function grantWithoutClaimer(gift: Doc<"gifts">): PlusGrant {
	const grant = gift.plusGrant;
	switch (grant?.state) {
		case "waiting":
		case "trying":
		case "stopped":
			return {
				state: "forfeited" as const,
				...(grant.endsAt !== undefined && { endsAt: grant.endsAt }),
			};
		default:
			return grant;
	}
}

export async function drainGiftsClaimed(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const gifts = await ctx.db
		.query("gifts")
		.withIndex("by_claimerProfileId", (q) =>
			q.eq("claimerProfileId", profileId)
		)
		.take(GIFT_ERASE_BATCH);
	const now = Date.now();
	for (const g of gifts) {
		const plusGrant = grantWithoutClaimer(g);
		const heldForThem =
			plusGrant?.state === "forfeited" && g.status === "unclaimed";
		await ctx.db.patch("gifts", g._id, {
			claimerProfileId: undefined,
			plusGrant,
			...(heldForThem && {
				claimedAt: g.claimedAt ?? now,
				status: "claimed" as const,
			}),
		});
	}
	return gifts.length === GIFT_ERASE_BATCH;
}

export const unsignGiftsGiven = internalMutation({
	args: {
		cursor: v.optional(v.string()),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { cursor, profileId }) => {
		const page = await ctx.db
			.query("gifts")
			.withIndex("by_giverProfileId", (q) => q.eq("giverProfileId", profileId))
			.paginate({ cursor: cursor ?? null, numItems: GIFT_ERASE_BATCH });
		for (const g of page.page) {
			const signed = g.name !== undefined || g.note !== undefined;
			if (signed && g.status !== "claimed") {
				await ctx.db.patch("gifts", g._id, {
					name: undefined,
					note: undefined,
				});
			}
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.gifts.erasure.unsignGiftsGiven, {
				cursor: page.continueCursor,
				profileId,
			});
		}
		return null;
	},
	returns: v.null(),
});

export async function drainGiftSignatureChecks(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const checks = await ctx.db
		.query("gift_signature_checks")
		.withIndex("by_profileId_and_hash", (q) => q.eq("profileId", profileId))
		.take(GIFT_ERASE_BATCH);
	for (const c of checks) {
		await ctx.db.delete("gift_signature_checks", c._id);
	}
	return checks.length === GIFT_ERASE_BATCH;
}

export async function drainGiftOffers(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const offers = await ctx.db
		.query("gift_offers")
		.withIndex("by_profileId_and_shownAt", (q) => q.eq("profileId", profileId))
		.take(GIFT_ERASE_BATCH);
	for (const o of offers) {
		await ctx.db.delete("gift_offers", o._id);
	}
	return offers.length === GIFT_ERASE_BATCH;
}
