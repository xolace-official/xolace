import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

export const teaches = (session: Doc<"sessions">) =>
	session.safeguardLevel !== "crisis" && session.kept !== false;

export const UNSCREENED_STATES: ReadonlySet<Doc<"sessions">["state"]> = new Set(
	["initiated", "input_received", "processing", "error"]
);

export const extractionOf = (ctx: QueryCtx, sessionId: Id<"sessions">) =>
	ctx.db
		.query("memory_item_extractions")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
		.unique();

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

const HISTORY_SCAN = 50;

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
