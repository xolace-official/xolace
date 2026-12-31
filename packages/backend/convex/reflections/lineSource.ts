import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { calmThroughout } from "../keptQuestions/offer";
import { isPoolable } from "../lib/poolability";
import { authorTagFor } from "../lib/reflectionAuthor";

/**
 * Which pooled peer reflections may be a peer line (`mayBeLine`). The card shows one to
 * someone who hasn't asked for it, so it asks more of a line than the pool does: distilled
 * from a session that is still there, read and calm throughout, by someone who hasn't left.
 * What was pooled before `mayBeLine` was written is never one.
 */

/** More than anyone has shared. Any past it are retired straight after. */
const LINES_READ = 500;

/** `calmThroughout`, and known to be: whatever they added is on record as read. */
export async function knownCalm(
	ctx: QueryCtx,
	session: Doc<"sessions">
): Promise<boolean> {
	if (!(await calmThroughout(ctx, session))) {
		return false;
	}
	if (session.wordsUnread === false) {
		return true;
	}
	const turns = await ctx.db
		.query("session_turns")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.collect();
	return !turns.some((turn) => turn.userInput?.trim());
}

/** Whether `text`, pooled from this session, may be one. */
export async function mayBeLine(
	ctx: MutationCtx,
	session: Doc<"sessions">,
	text: string
): Promise<boolean> {
	const theirs = session.distilledText === text && isPoolable(session);
	if (!theirs || session.talkSafety) {
		return false;
	}
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", session.emotionalProfileId)
		)
		.unique();
	return user?.accountStatus === "active" && (await knownCalm(ctx, session));
}

/** What this session put in the pool: the same words, with its author's tag. */
async function pooledFrom(
	ctx: MutationCtx,
	session: Doc<"sessions">
): Promise<Doc<"reflections">[]> {
	const { distilledText, emotionalProfileId } = session;
	const tag = distilledText ? await authorTagFor(emotionalProfileId) : null;
	if (!(tag && distilledText)) {
		return [];
	}
	const pooled: Doc<"reflections">[] = [];
	const sameWords = ctx.db
		.query("reflections")
		.withIndex("by_seed_displayText", (q) =>
			q.eq("isSeed", false).eq("displayText", distilledText)
		);
	for await (const reflection of sameWords) {
		if (reflection.authorTag === tag) {
			pooled.push(reflection);
		}
	}
	return pooled;
}

/** The session is being deleted: what it shared stays in the pool, but is no line. */
export async function retireSessionLine(
	ctx: MutationCtx,
	session: Doc<"sessions">
): Promise<void> {
	for (const { _id, mayBeLine: may } of await pooledFrom(ctx, session)) {
		if (may) {
			await ctx.db.patch("reflections", _id, { mayBeLine: undefined });
		}
	}
}

/** They asked to leave: none of theirs is a line from now on, before the purge begins. */
export async function retireLines(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const authorTag = await authorTagFor(profileId);
	if (!authorTag) {
		return;
	}
	const lines = await ctx.db
		.query("reflections")
		.withIndex("by_authorTag_and_mayBeLine", (q) =>
			q.eq("authorTag", authorTag).eq("mayBeLine", true)
		)
		.take(LINES_READ);
	for (const { _id } of lines) {
		await ctx.db.patch("reflections", _id, { mayBeLine: undefined });
	}
	if (lines.length === LINES_READ) {
		await ctx.scheduler.runAfter(
			0,
			internal.reflections.lineSource.retireRest,
			{ profileId }
		);
	}
}

export const retireRest = internalMutation({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }): Promise<null> => {
		await retireLines(ctx, profileId);
		return null;
	},
	returns: v.null(),
});
