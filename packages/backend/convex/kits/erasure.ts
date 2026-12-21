import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

const BATCH = 50;

/**
 * Account deletion: the kits a person made stay with everyone who installed
 * them, credited to "a former maker", and lose the maker's id. Returns true
 * while more remain.
 */
export async function releaseKitsForDeletion(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const made = await ctx.db
		.query("kits")
		.withIndex("by_maker", (q) => q.eq("makerUserId", profileId))
		.take(BATCH);
	for (const kit of made) {
		await ctx.db.patch("kits", kit._id, {
			credit: { kind: "former" },
			makerUserId: undefined,
		});
	}
	return made.length === BATCH;
}

/**
 * Account deletion and a data wipe: their installed kits' records. The kit
 * tools themselves are memory items, drained with the rest of memory, so a
 * copy left behind would point at tools that are gone. Returns true while
 * more remain.
 */
export async function drainKitInstalls(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const installs = await ctx.db
		.query("kit_installs")
		.withIndex("by_emotionalProfileId_and_kitId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH);
	for (const install of installs) {
		await ctx.db.delete("kit_installs", install._id);
	}
	return installs.length === BATCH;
}
