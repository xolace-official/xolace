import type { UserIdentity } from "convex/server";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * "Hide it from me", after reporting a kit (#1247): it's gone from the shelf and
 * a Xolacer's profile for them alone. A link still opens it, and their copy
 * stays theirs.
 */

/** More kits than anyone will report. */
const HIDES_READ = 500;
const BATCH = 50;

export type HiddenKits = ReadonlySet<Id<"kits">>;

export async function hiddenBy(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<HiddenKits> {
	const hides = await ctx.db
		.query("kit_hides")
		.withIndex("by_emotionalProfileId_and_kitId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(HIDES_READ);
	return new Set(hides.map(({ kitId }) => kitId));
}

/** The same for whoever is signed in, who may have no account made yet. */
export async function hiddenFrom(
	ctx: QueryCtx,
	{ tokenIdentifier }: UserIdentity
): Promise<HiddenKits> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
		.unique();
	return user ? await hiddenBy(ctx, user.emotionalProfileId) : new Set();
}

export async function hideKit(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	kitId: Id<"kits">
): Promise<void> {
	const hidden = await ctx.db
		.query("kit_hides")
		.withIndex("by_emotionalProfileId_and_kitId", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).eq("kitId", kitId)
		)
		.unique();
	if (!hidden) {
		await ctx.db.insert("kit_hides", {
			createdAt: Date.now(),
			emotionalProfileId,
			kitId,
		});
	}
}

/** Account deletion and a data wipe. Returns true while more remain. */
export async function drainKitHides(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const hides = await ctx.db
		.query("kit_hides")
		.withIndex("by_emotionalProfileId_and_kitId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH);
	for (const { _id } of hides) {
		await ctx.db.delete("kit_hides", _id);
	}
	return hides.length === BATCH;
}
