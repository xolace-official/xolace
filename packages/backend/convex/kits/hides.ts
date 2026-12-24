import type { UserIdentity } from "convex/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { blockedAmong } from "./makerBlocks";

/**
 * "Hide it from me", after reporting a kit (#1247): it's gone from the shelf and
 * a Xolacer's profile for them alone. A link still opens it, and their copy
 * stays theirs. `hiddenFor` adds the kits a block takes away (#1253).
 */

/** More kits than anyone will report. */
const HIDES_READ = 500;
const BATCH = 50;

type HiddenKits = ReadonlySet<Id<"kits">>;

async function hiddenBy(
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

export type IsHidden = (kit: Doc<"kits">) => boolean | Promise<boolean>;

/**
 * What the shelf and a Xolacer's profile leave out for someone: the kits they
 * hid, and those of a maker they blocked (#1253).
 */
export async function hiddenFor(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<IsHidden> {
	const hidden = await hiddenBy(ctx, profileId);
	const blocked = await blockedAmong(ctx, profileId);
	return (kit) => hidden.has(kit._id) || blocked(kit);
}

/** The same for whoever is signed in, who may have no account made yet. */
export async function hiddenFrom(
	ctx: QueryCtx,
	{ tokenIdentifier }: UserIdentity
): Promise<IsHidden> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
		.unique();
	return user ? await hiddenFor(ctx, user.emotionalProfileId) : () => false;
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
