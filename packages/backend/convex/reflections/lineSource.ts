import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { calmThroughout } from "../keptQuestions/offer";
import { isPoolable } from "../lib/poolability";
import { authorTagFor } from "../lib/reflectionAuthor";

/**
 * Which pooled peer reflections may be a peer line (`mayBeLine`). The card shows one to
 * someone who hasn't asked for it, so it asks more of a line than the pool does: distilled
 * from a session that is still there, calm throughout, by someone who hasn't left.
 */

/** More than anyone has shared. What is left, their sessions' erasure retires. */
const LINES_READ = 500;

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
	return (
		user?.accountStatus === "active" && (await calmThroughout(ctx, session))
	);
}

/** What this session put in the pool: the same words, with its author's tag. */
async function pooledFrom(
	ctx: MutationCtx,
	session: Doc<"sessions">
): Promise<Doc<"reflections">[]> {
	const { contributedReflection, distilledText, emotionalProfileId } = session;
	const tag =
		contributedReflection && distilledText
			? await authorTagFor(emotionalProfileId)
			: null;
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

/** For what was pooled before `mayBeLine` was written (`migrations.allowPeerLines`). */
export async function allowSessionLine(
	ctx: MutationCtx,
	session: Doc<"sessions">
): Promise<void> {
	for (const { _id, displayText, mayBeLine: may } of await pooledFrom(
		ctx,
		session
	)) {
		if (!may && (await mayBeLine(ctx, session, displayText))) {
			await ctx.db.patch("reflections", _id, { mayBeLine: true });
		}
	}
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
}
