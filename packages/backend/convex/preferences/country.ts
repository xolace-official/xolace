import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import {
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { countryFromRegion } from "../outreach/channels";
import { preferencesRow } from "./row";

export async function countryOf(
	ctx: QueryCtx | MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<string | undefined> {
	return (await preferencesRow(ctx, emotionalProfileId))?.country;
}

export const ofProfile = internalQuery({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: (ctx, { emotionalProfileId }) =>
		countryOf(ctx, emotionalProfileId).then((c) => c ?? null),
	returns: v.union(v.null(), v.string()),
});

export const ofCaller = internalQuery({
	args: {},
	handler: async (ctx) =>
		(await countryOf(ctx, (await requireAuth(ctx)).profile._id)) ?? null,
	returns: v.union(v.null(), v.string()),
});

/**
 * Keeps the device's region (ISO 3166-1 alpha-2) as the person's country. Any
 * valid code is kept, not only the ones with resources today, so a country
 * added to the list later applies without another write. Nothing is written
 * when it's unchanged, not a code, or before onboarding made the row.
 */
export const setCountry = mutation({
	args: { regionCode: v.string() },
	handler: async (ctx, { regionCode }) => {
		const { profile } = await requireAuth(ctx);
		const country = countryFromRegion(regionCode);
		const row = await preferencesRow(ctx, profile._id);
		if (country && row && row.country !== country) {
			await ctx.db.patch("preferences", row._id, { country });
		}
		return null;
	},
	returns: v.null(),
});
