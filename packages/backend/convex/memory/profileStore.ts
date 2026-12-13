import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

// =============================================================
// THE MEMORY PROFILE'S STORE (#1083): what other memory code calls when
// memory items change or go. Kept apart from the builder
// (`memory/profile.ts`) so memory items can call it without a cycle.
//
// - `queueProfileBuild`: memory items changed; rebuild off the critical path.
// - `dropLinesCiting`: items are being deleted; no stored line may outlive
//   its evidence, so the lines citing them go in the same transaction.
// - `drainMemoryProfile`: the data wipe, account deletion and memory off.
// - `setProfileCalibration`: the tone loop's calibration, carried over.
// =============================================================

/** Rows drained per page. */
const PAGE = 100;

/** A user's memory profile row, or null. */
export const memoryProfileRow = (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<Doc<"memory_profiles"> | null> =>
	ctx.db
		.query("memory_profiles")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.unique();

/** Signature rows read at most: a few per run, older runs cleared at its end. */
const SIGNATURE_ROWS = 50;

/** A user's signature insights, newest run first. */
export const signatureRows = (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	limit = SIGNATURE_ROWS
): Promise<Doc<"signature_insights">[]> =>
	ctx.db
		.query("signature_insights")
		.withIndex("by_emotionalProfileId_and_runAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.order("desc")
		.take(limit);

/** Queue a rebuild of this user's memory profile, once while it waits. */
export async function queueProfileBuild(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	opts: {
		/** Queued by the memory backfill (#1086): its build is the backfill's cost. */
		backfill?: boolean;
	} = {}
): Promise<void> {
	const waiting = await ctx.db
		.query("memory_profile_queue")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.first();
	if (!waiting) {
		await ctx.db.insert("memory_profile_queue", {
			...(opts.backfill ? { backfill: true } : {}),
			emotionalProfileId: profileId,
			queuedAt: Date.now(),
		});
	} else if (waiting.backfill && !opts.backfill) {
		// A live change would have built it anyway: the build is theirs.
		await ctx.db.patch("memory_profile_queue", waiting._id, {
			backfill: undefined,
		});
	}
}

/**
 * Keep their semantic profile from every reader for good (`semanticCut`):
 * they forgot something, and it cites nothing a forget could take out. A
 * user with no memory profile yet gets the mark with their first build,
 * while the forget or its do-not-record entry stands.
 */
export async function cutSemanticProfile(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const row = await memoryProfileRow(ctx, profileId);
	if (row && !row.semanticCut) {
		await ctx.db.patch("memory_profiles", row._id, { semanticCut: true });
	}
}

/**
 * Drop every stored line citing one of these items: call it wherever memory
 * items are deleted (a session purge, a forget), in the same transaction.
 */
export async function dropLinesCiting(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	itemIds: Id<"memory_items">[]
): Promise<void> {
	if (itemIds.length === 0) {
		return;
	}
	const row = await memoryProfileRow(ctx, profileId);
	if (!row) {
		return;
	}
	const gone = new Set<string>(itemIds);
	const lines = row.lines.filter((l) => !l.itemIds.some((id) => gone.has(id)));
	if (lines.length !== row.lines.length) {
		await ctx.db.patch("memory_profiles", row._id, { lines });
		// What the survivors can still say, a summary entry included.
		await queueProfileBuild(ctx, profileId);
	}
}

/**
 * One page of everything the memory profile keeps about a user: the row,
 * its place in the queue and their signature insights. Returns whether
 * anything is left. A step of the data wipe, account deletion and memory off.
 */
export async function drainMemoryProfile(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const row = await memoryProfileRow(ctx, profileId);
	if (row) {
		await ctx.db.delete("memory_profiles", row._id);
	}
	const queued = await ctx.db
		.query("memory_profile_queue")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(PAGE);
	for (const q of queued) {
		await ctx.db.delete("memory_profile_queue", q._id);
	}
	const signatures = await signatureRows(ctx, profileId, PAGE);
	for (const s of signatures) {
		await ctx.db.delete("signature_insights", s._id);
	}
	// Where a memory backfill (#1086) had got to with them: it reads nothing
	// more of theirs, and the run goes on to the next user.
	const backfills = await ctx.db
		.query("memory_backfill_users")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(PAGE);
	for (const b of backfills) {
		await ctx.db.delete("memory_backfill_users", b._id);
	}
	return (
		queued.length === PAGE ||
		signatures.length === PAGE ||
		backfills.length === PAGE
	);
}

/**
 * Delete the signature insights citing any of these sessions: a session
 * purge (retention, the wipe, deletion), in its transaction.
 */
export async function purgeSessionSignatures(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionIds: Id<"sessions">[]
): Promise<void> {
	if (sessionIds.length === 0) {
		return;
	}
	const gone = new Set<string>(sessionIds);
	// A user keeps a few per run, and a run's end clears the older runs'.
	for (const row of await signatureRows(ctx, profileId)) {
		if (row.citedSessionIds.some((id) => gone.has(id))) {
			await ctx.db.delete("signature_insights", row._id);
		}
	}
}

/**
 * How to talk to them: the tone loop's calibration, on the memory profile
 * once they have one. Before that the semantic profile carries it, and the
 * first build copies it over.
 */
export async function setProfileCalibration(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	calibration: string
): Promise<void> {
	const row = await memoryProfileRow(ctx, profileId);
	if (row && row.calibration !== calibration) {
		await ctx.db.patch("memory_profiles", row._id, { calibration });
	}
}
