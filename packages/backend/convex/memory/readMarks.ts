import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

// =============================================================
// WHAT MEMORY ITEMS HAVE READ (#1078, #1086): which sessions extraction may
// read, has read, and has still to. A leaf beside the queue
// (`memory/items.ts`) and the memory backfill (`memory/backfill.ts`), so the
// two agree and the gate can ask without a cycle.
// =============================================================

/** Whether a session may teach memory anything at all. */
export const teaches = (session: Doc<"sessions">) =>
	session.safeguardLevel !== "crisis" && session.kept !== false;

/**
 * States in which a reopened Talk's new turns (from `talkFromSeq`) have no
 * safeguard verdict yet: live again after "Say more", being mirrored again,
 * or failed before its new verdict.
 */
export const UNSCREENED_STATES: ReadonlySet<Doc<"sessions">["state"]> = new Set(
	["initiated", "input_received", "processing", "error"]
);

/** The mark extraction left on a session it read, or null. */
export const extractionOf = (ctx: QueryCtx, sessionId: Id<"sessions">) =>
	ctx.db
		.query("memory_item_extractions")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
		.unique();

/**
 * Whether the memory backfill (#1086) may read this session: one the live
 * queue would read, never read and not waiting for it; with `since`, the
 * time memory was last turned back on.
 */
export async function awaitsExtraction(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	since: number
): Promise<boolean> {
	if (
		!teaches(session) ||
		session.createdAt < since ||
		UNSCREENED_STATES.has(session.state) ||
		(await extractionOf(ctx, session._id))
	) {
		return false;
	}
	const waiting = await ctx.db
		.query("memory_item_queue")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
		.first();
	return waiting === null;
}

/**
 * Whether a backfill step may read this session for its user: what the live
 * path would read and has not (`awaitsExtraction`), with a mirror to read.
 */
export async function backfillable(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	since: number
): Promise<boolean> {
	if (!(await awaitsExtraction(ctx, session, since))) {
		return false;
	}
	const metadata = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.first();
	return metadata !== null;
}

/** Sessions `historyUnread` looks through for one that settles it. */
const HISTORY_SCAN = 50;

/**
 * Whether they have sessions from before memory items that nothing has read
 * yet, for someone no memory backfill has named (the gate asks those rows
 * first). Their oldest session memory could read settles it: still waiting
 * for a backfill, they have; read or queued, the live queue has had every
 * session of theirs since, and they joined after memory items. One memory
 * never reads (a crisis session, one with no mirror) says nothing either
 * way, and a scan that ends on those alone counts as unread.
 */
export async function historyUnread(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since: number
): Promise<boolean> {
	const oldest = await ctx.db
		.query("sessions")
		.withIndex("by_profile_time", (q) =>
			q.eq("emotionalProfileId", profileId).gte("createdAt", since)
		)
		.take(HISTORY_SCAN);
	for (const session of oldest) {
		if (!teaches(session) || UNSCREENED_STATES.has(session.state)) {
			continue;
		}
		if (await backfillable(ctx, session, since)) {
			return true;
		}
		if (!(await awaitsExtraction(ctx, session, since))) {
			return false;
		}
	}
	return oldest.length === HISTORY_SCAN;
}
