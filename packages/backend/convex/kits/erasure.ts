import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { anyKitToolInstall } from "../memory/items";
import { purgeInstall, purgeLeftOverTools, purgePage } from "./purge";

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
 * purge (`./purge.ts`), as uninstall runs it, then one batch of whatever purge
 * is still running per call, then any kit tool no installed kit points at any
 * more gets a purge too. Memory's own drain leaves kit tools to this. Returns
 * true while more remain.
 *
 * Convex allows one paginated query per function, and a purge batch runs one:
 * this calls `purgePage` at most once, and nothing else in the wipe or
 * deletion mutation may paginate.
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
		// Erasure runs the batches below, one per call; a scheduled step
		// would page the same tools beside it.
		await purgeInstall(ctx, install, { schedule: false });
	}
	if (installs.length === BATCH) {
		return true;
	}
	const runningPurge = () =>
		ctx.db
			.query("kit_purges")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.first();
	if (!(await runningPurge())) {
		const leftOver = await anyKitToolInstall(ctx, profileId);
		if (leftOver) {
			await purgeLeftOverTools(ctx, profileId, leftOver);
		}
	}
	const running = await runningPurge();
	if (!running) {
		return false;
	}
	await purgePage(ctx, running);
	return true;
}
