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

/**
 * The person's country, for the crisis and support resources the safeguard
 * shows (`ai/safeguard.ts`, `resourcesFor`). The app sends the device's region
 * on open; the backend has no other way to know it. Unknown until then, and
 * for a build from before this, which gets the fallback list.
 */

/** The stored country, or undefined when the app hasn't sent one. */
export async function countryOf(
	ctx: QueryCtx | MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<string | undefined> {
	return (await preferencesRow(ctx, emotionalProfileId))?.country;
}

/** `countryOf` for an action. */
export const ofProfile = internalQuery({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: (ctx, { emotionalProfileId }) =>
		countryOf(ctx, emotionalProfileId).then((c) => c ?? null),
	returns: v.union(v.null(), v.string()),
});

/** `countryOf` for an action acting as the signed-in person. */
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
