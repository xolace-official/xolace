import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { anyKitToolInstall } from "../memory/items";
import { purgePage, startPurge } from "./purge";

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
 * Account deletion and a data wipe: every installed kit, through the one kit
 * purge (`./purge.ts`), as uninstall runs it: each copy becomes a purge, then
 * one batch of a purge runs per call, then any kit tool no copy points at any
 * more gets one too. Memory's own drain leaves kit tools to this. Returns true
 * while more remain.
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
		await startPurge(ctx, install);
		await ctx.db.delete("kit_installs", install._id);
	}
	if (installs.length === BATCH) {
		return true;
	}
	let purge = await ctx.db
		.query("kit_purges")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.first();
	if (!purge) {
		// A kit tool no copy points at any more.
		const leftOver = await anyKitToolInstall(ctx, profileId);
		purge = leftOver
			? await ctx.db.get(
					"kit_purges",
					await startPurge(ctx, {
						_id: leftOver,
						emotionalProfileId: profileId,
					})
				)
			: null;
	}
	if (!purge) {
		return false;
	}
	await purgePage(ctx, purge);
	return true;
}
