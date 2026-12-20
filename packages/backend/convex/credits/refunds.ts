import { type ObjectType, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { takeBackGift } from "../gifts/refunds";
import { giftProductOf } from "../lib/shared";
import { packCredits } from "./config";
import { takeBackPack } from "./credits";

type ProfileId = Id<"emotional_profiles">;

const refundArgs = {
	eventId: v.string(),
	productId: v.string(),
	transactionId: v.string(),
};

interface Taken {
	askedBy: ProfileId | undefined;
	from: ProfileId | undefined;
	giftId?: Id<"gifts">;
	owed: number;
	productId: string;
	requested: number;
	takenBack: number;
}

const REFUNDS_TO_FLAG = 2;
export const refundOf = (ctx: QueryCtx, transactionId: string) =>
	ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_transactionId", (q) => q.eq("transactionId", transactionId))
		.first();

export async function refundsAskedBy(
	ctx: QueryCtx,
	profileId: ProfileId,
	cap: number
) {
	const packs = (
		await ctx.db
			.query("credit_pack_refunds")
			.withIndex("by_emotionalProfileId_and_giftId", (q) =>
				q.eq("emotionalProfileId", profileId).eq("giftId", undefined)
			)
			.take(cap)
	).length;
	if (packs >= cap) {
		return packs;
	}
	const gifts = await ctx.db
		.query("gifts")
		.withIndex("by_giverProfileId_and_refundedAt", (q) =>
			q.eq("giverProfileId", profileId).gt("refundedAt", 0)
		)
		.take(cap - packs);
	return packs + gifts.length;
}

async function flagIfRepeated(
	ctx: MutationCtx,
	profileId: ProfileId,
	now: number
) {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (!profile || profile.creditPackRefundsFlaggedAt !== undefined) {
		return;
	}
	if (
		(await refundsAskedBy(ctx, profile._id, REFUNDS_TO_FLAG)) >= REFUNDS_TO_FLAG
	) {
		await ctx.db.patch("emotional_profiles", profile._id, {
			creditPackRefundsFlaggedAt: now,
		});
	}
}

const familyOf = (productId: string) => {
	if (packCredits(productId) !== undefined) {
		return "pack";
	}
	const gift = giftProductOf(productId);
	if (!gift) {
		return;
	}
	return gift.kind === "credits" ? "credit gift" : "Plus-month gift";
};

async function takeBackGrant(
	ctx: MutationCtx,
	args: ObjectType<typeof refundArgs>,
	grant: Doc<"credit_pack_grants"> | null
): Promise<Taken> {
	const owner = grant?.emotionalProfileId;
	const profile = owner ? await ctx.db.get("emotional_profiles", owner) : null;
	const { owed, takenBack } =
		grant && profile
			? await takeBackPack(ctx, {
					credits: grant.credits,
					productId: grant.productId,
					profileId: profile._id,
					transactionId: args.transactionId,
				})
			: { owed: 0, takenBack: 0 };
	return {
		askedBy: owner,
		from: owner,
		owed,
		productId: grant?.productId ?? args.productId,
		requested: grant?.credits ?? 0,
		takenBack,
	};
}

export const refund = internalMutation({
	args: refundArgs,
	handler: async (ctx, args) => {
		if (await refundOf(ctx, args.transactionId)) {
			return { takenBack: 0 };
		}
		const now = Date.now();
		const grant = await ctx.db
			.query("credit_pack_grants")
			.withIndex("by_transactionId", (q) =>
				q.eq("transactionId", args.transactionId)
			)
			.first();
		const gift = grant
			? null
			: await ctx.db
					.query("gifts")
					.withIndex("by_transactionId", (q) =>
						q.eq("transactionId", args.transactionId)
					)
					.first();
		let taken: Taken;
		if (gift) {
			taken = await takeBackGift(ctx, gift, now);
		} else {
			const family = grant ? "pack" : familyOf(args.productId);
			if (!family) {
				return { takenBack: 0 };
			}
			if (!grant) {
				console.error(
					`[credits] ${family} refund matches no purchase: transaction ${args.transactionId}, product ${args.productId}, event ${args.eventId}`
				);
			}
			taken = await takeBackGrant(ctx, args, grant);
		}
		await ctx.db.insert("credit_pack_refunds", {
			emotionalProfileId: taken.from,
			eventId: args.eventId,
			...(taken.giftId && { giftId: taken.giftId }),
			...(taken.owed > 0 && { owed: taken.owed }),
			productId: taken.productId,
			refundedAt: now,
			requested: taken.requested,
			takenBack: taken.takenBack,
			transactionId: args.transactionId,
		});
		if (taken.askedBy) {
			await flagIfRepeated(ctx, taken.askedBy, now);
		}
		return { takenBack: taken.takenBack };
	},
	returns: v.object({ takenBack: v.number() }),
});
