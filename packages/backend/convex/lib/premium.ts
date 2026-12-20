import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { revenuecat } from "../revenuecat";

export const PLUS_ENTITLEMENT_ID = "xolace-plus";

export type PremiumTier = "free" | "plus";

export async function hasPremium(
	ctx: QueryCtx | MutationCtx,
	profile: Doc<"emotional_profiles">
): Promise<boolean> {
	if (process.env.PREMIUM_DEV_OVERRIDE === "true") {
		return true;
	}
	return await revenuecat.hasEntitlement(ctx, {
		appUserId: profile._id,
		entitlementId: PLUS_ENTITLEMENT_ID,
	});
}

export async function getTier(
	ctx: QueryCtx | MutationCtx,
	profile: Doc<"emotional_profiles">
): Promise<{ isPremium: boolean; tier: PremiumTier }> {
	const isPremium = await hasPremium(ctx, profile);
	return { isPremium, tier: isPremium ? "plus" : "free" };
}

export async function requirePremium(
	ctx: QueryCtx | MutationCtx,
	profile: Doc<"emotional_profiles">,
	feature: string
): Promise<void> {
	if (!(await hasPremium(ctx, profile))) {
		throw new Error(`Xolace+ required: ${feature}`);
	}
}
