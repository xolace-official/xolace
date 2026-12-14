import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import { ingestEpisode } from "../episodicMemory";
import { drainMemoryProfile } from "./profileStore";

// =============================================================
// MEMORY PURGES (#1075): everything derived follows its sources.
//
// Turning personal memory off purges what was kept: the memory profile, the
// insights written from their sessions, the memory items (but not the
// do-not-record list, which stays forgotten), the user's own words in their
// Understandings and in the profile's words teaser, their daily-quote replies,
// and the words in existing episodes, which are rebuilt as metadata only.
// How sessions felt stays, so compounding, stats and streaks keep working.
// Turning memory back on starts fresh (`personalMemoryResumedAt`): the gate
// recites nothing from before it, and writes while it is off keep no words.
//
// Data retention drops a memory profile whose sources it purged
// (`isBuiltBefore`). Session deletion, the data wipe and account deletion
// purge the rest in jobs/ (lib/sessionCascade.test.ts pins each job).
// =============================================================

const PAGE = 100;
const REBUILD_PAGE = 25;
// An episode whose rebuild keeps failing is tried this many times, waiting
// REBUILD_RETRY_MS, then four times as long each time after (30s, 2m, 8m).
// After that it is never dropped: it may still hold their words, so it is
// retried every REBUILD_SLOW_RETRY_MS, on the scheduler, for as long as it
// fails, and each failure is logged as an error.
const MAX_REBUILD_TRIES = 4;
const REBUILD_RETRY_MS = 30_000;
const REBUILD_BACKOFF = 4;
const REBUILD_SLOW_RETRY_MS = 6 * 60 * 60 * 1000;
// Live talks hold a copy of what memory knew; a person has one or two at most,
// among their other sessions still in progress. Clearing the newest is
// tidiness: a copy from another memory generation is never served anyway
// (talk/remember.ts `talkCopyFresh`), however many sessions are in progress.
const LIVE_SESSIONS = 50;

/**
 * Purge what personal memory kept once it is turned off. What a reader would
 * otherwise still find if memory were turned back on before the background
 * steps run goes in the same transaction as the off: the memory profile
 * pointer, the words teaser, and live talks' copies of what memory knew.
 */
export async function purgeMemoryOff(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	await ctx.db.patch("emotional_profiles", emotionalProfileId, {
		currentSemanticProfileId: undefined,
		frequentWords: undefined,
	});
	// The memory profile built from items (#1083) goes with the pointer: its
	// signature insights and queue place follow in `dropDerivedMemory`.
	await drainMemoryProfile(ctx, emotionalProfileId);
	const liveTalks = await ctx.db
		.query("sessions")
		.withIndex("by_profile_state", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).eq("state", "initiated")
		)
		.order("desc")
		.take(LIVE_SESSIONS);
	for (const talk of liveTalks) {
		if (talk.talkMemory !== undefined || talk.talkRecall !== undefined) {
			await ctx.db.patch("sessions", talk._id, {
				talkCheckIn: undefined,
				talkMemory: undefined,
				talkRecall: undefined,
			});
		}
	}
	const steps = [
		internal.memory.purge.dropDerivedMemory,
		internal.memory.purge.stripUnderstandingWords,
		internal.episodicMemory.purgeAllRepliesForProfile,
		// Memory items and their lane (#1078); the do-not-record list stays.
		internal.memory.items.dropItemsForMemoryOff,
	] as const;
	for (const step of steps) {
		await ctx.scheduler.runAfter(0, step, { emotionalProfileId });
	}
	// Only what was written before the off: a late page must not clear what
	// they wrote once memory was back on.
	await ctx.scheduler.runAfter(0, internal.memory.purge.clearFollowUpAnchors, {
		before: Date.now(),
		emotionalProfileId,
	});
	await ctx.scheduler.runAfter(0, internal.memory.purge.rebuildEpisodes, {
		emotionalProfileId,
	});
}

/**
 * Whether a memory profile version was built only from sessions older than
 * `cutoff`: its last write came before it. A version from before `updatedAt`
 * existed counts from when it was minted; if a later in-place write is lost
 * with it, the next consolidation writes a new one.
 */
export const isBuiltBefore = (
	version: Doc<"semantic_profiles">,
	cutoff: number
) => (version.updatedAt ?? version.createdAt) < cutoff;

/**
 * Delete what was written from their words, a page at a time: every memory
 * profile version and insight, the profile's pointer and its words teaser.
 */
export const dropDerivedMemory = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		await ctx.db.patch("emotional_profiles", emotionalProfileId, {
			currentSemanticProfileId: undefined,
			frequentWords: undefined,
		});
		const versions = await ctx.db
			.query("semantic_profiles")
			.withIndex("by_profile_version", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(PAGE);
		for (const version of versions) {
			await ctx.db.delete("semantic_profiles", version._id);
		}
		const insights = await ctx.db
			.query("steadiness_insights")
			.withIndex("by_emotionalProfileId_and_oldestCitedAt", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(PAGE);
		for (const insight of insights) {
			await ctx.db.delete("steadiness_insights", insight._id);
		}
		// The memory profile built from items and its insights (#1083).
		const moreProfile = await drainMemoryProfile(ctx, emotionalProfileId);
		if (versions.length === PAGE || insights.length === PAGE || moreProfile) {
			await ctx.scheduler.runAfter(0, internal.memory.purge.dropDerivedMemory, {
				emotionalProfileId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** Empty "their words" on every Understanding, a page at a time. */
export const stripUnderstandingWords = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { cursor, emotionalProfileId }) => {
		const page = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_createdAt", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.paginate({ cursor: cursor ?? null, numItems: PAGE });
		for (const row of page.page) {
			if (row.userLanguageTags.length > 0) {
				await ctx.db.patch("emotional_metadata", row._id, {
					userLanguageTags: [],
				});
			}
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.memory.purge.stripUnderstandingWords,
				{ cursor: page.continueCursor, emotionalProfileId }
			);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Clear what follow-ups were anchored on (#1104), a page at a time: the item,
 * its kind and the question written from it, and an event's day and planned
 * nudge, which gives the card back to its cadence (#1110), the tools its
 * next step ranked and the one they started (#1108), and their What helped?
 * pick, the pick they undid (#1114) and what their words kept (#1109). `cardText` stays,
 * a feeling question old builds, the nudge and the widget read.
 *
 * `before` is when memory was turned off: a page that runs after memory is
 * back on leaves a card made after it alone, and on an older card the I'll
 * do it, pick and words stamped after it (the same millisecond counts as
 * before). A page scheduled before it existed has none and clears every
 * card, as it always did.
 */
export const clearFollowUpAnchors = internalMutation({
	args: {
		before: v.optional(v.number()),
		cursor: v.optional(v.union(v.string(), v.null())),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { before, cursor, emotionalProfileId }) => {
		const page = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_created", (q) => {
				const mine = q.eq("emotionalProfileId", emotionalProfileId);
				return before === undefined ? mine : mine.lte("createdAt", before);
			})
			.paginate({ cursor: cursor ?? null, numItems: PAGE });
		const kept = (stamp: { at: number } | undefined) =>
			before !== undefined && stamp !== undefined && stamp.at > before;
		for (const card of page.page) {
			const helpedNote = kept(card.helpedNote) ? card.helpedNote : undefined;
			const helpedPick = kept(card.helpedPick) ? card.helpedPick : undefined;
			const helpedPickUndone = kept(card.helpedPickUndone)
				? card.helpedPickUndone
				: undefined;
			const toolStarted = kept(card.toolStarted) ? card.toolStarted : undefined;
			if (
				card.anchorKind !== undefined ||
				card.anchorItemId !== undefined ||
				card.nudgeAt !== undefined ||
				card.fittingTools !== undefined ||
				card.toolStarted !== toolStarted ||
				card.helpedPick !== helpedPick ||
				card.helpedPickUndone !== helpedPickUndone ||
				card.helpedNote !== helpedNote
			) {
				await ctx.db.patch("follow_up_cards", card._id, {
					anchorDate: undefined,
					anchorItemId: undefined,
					anchorKind: undefined,
					anchorQuestion: undefined,
					anchorQuestionAfter: undefined,
					fittingTools: undefined,
					helpedNote,
					helpedPick,
					helpedPickUndone,
					nudgeAt: undefined,
					toolStarted,
				});
			}
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.memory.purge.clearFollowUpAnchors,
				{
					cursor: page.continueCursor,
					emotionalProfileId,
					...(before === undefined ? {} : { before }),
				}
			);
		}
		return null;
	},
	returns: v.null(),
});

/** One page of a user's session ids, for the episode rebuild. */
export const sessionPage = internalQuery({
	args: {
		cursor: v.union(v.string(), v.null()),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { cursor, emotionalProfileId }) => {
		const page = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.paginate({ cursor, numItems: REBUILD_PAGE });
		return {
			continueCursor: page.continueCursor,
			ids: page.page.map((s) => s._id),
			isDone: page.isDone,
		};
	},
	returns: v.object({
		continueCursor: v.string(),
		ids: v.array(v.id("sessions")),
		isDone: v.boolean(),
	}),
});

/**
 * Rebuild each episode (`failedTries` of them already failed), each on its
 * own: one that fails is tried again later and never stops the rest. A few
 * quick tries, then every few hours until it settles, logged as an error.
 */
async function rebuildEach(
	ctx: ActionCtx,
	sessionIds: Id<"sessions">[],
	failedTries: number
): Promise<void> {
	const failed: Id<"sessions">[] = [];
	for (const sessionId of sessionIds) {
		try {
			await ingestEpisode(ctx, sessionId, { replacePrior: true });
		} catch (error) {
			console.warn("[memoryPurge] episode rebuild failed", {
				message: error instanceof Error ? error.message : String(error),
				sessionId,
			});
			failed.push(sessionId);
		}
	}
	if (failed.length === 0) {
		return;
	}
	const tries = failedTries + 1;
	const slow = tries >= MAX_REBUILD_TRIES;
	if (slow) {
		console.error("[memoryPurge] episode rebuild still failing", {
			retryInMs: REBUILD_SLOW_RETRY_MS,
			sessionIds: failed,
			tries,
		});
	}
	await ctx.scheduler.runAfter(
		slow
			? REBUILD_SLOW_RETRY_MS
			: REBUILD_RETRY_MS * REBUILD_BACKOFF ** (tries - 1),
		internal.memory.purge.retryEpisodes,
		{ failedTries: tries, sessionIds: failed }
	);
}

/**
 * Re-embed every episode of a user. Ingestion decides what each holds, so
 * after memory is turned off this leaves only how each session felt. Every
 * earlier version of each episode goes first: the store keeps a replaced
 * version's text, so replacing alone would keep their words. A page's
 * failures are retried on their own (`retryEpisodes`); the next page is
 * scheduled whatever this one's episodes did.
 */
export const rebuildEpisodes = internalAction({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { cursor, emotionalProfileId }) => {
		const page = await ctx.runQuery(internal.memory.purge.sessionPage, {
			cursor: cursor ?? null,
			emotionalProfileId,
		});
		try {
			await rebuildEach(ctx, page.ids, 0);
		} finally {
			if (!page.isDone) {
				await ctx.scheduler.runAfter(0, internal.memory.purge.rebuildEpisodes, {
					cursor: page.continueCursor,
					emotionalProfileId,
				});
			}
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Rebuild episodes again after `failedTries` failed tries: the purge's page
 * whose embed failed, or an ingest whose check after adding their words
 * couldn't finish (`UnsettledEpisode`). Idempotent: each is rebuilt to what
 * it should hold now.
 */
export const retryEpisodes = internalAction({
	args: {
		failedTries: v.number(),
		sessionIds: v.array(v.id("sessions")),
	},
	handler: async (ctx, { failedTries, sessionIds }) => {
		await rebuildEach(ctx, sessionIds, failedTries);
		return null;
	},
	returns: v.null(),
});

/**
 * One page of preferences rows with personal memory off. A scan, not an
 * index: it serves only the one-shot backfill, run by hand once per
 * deployment, and an index on the setting would cost every preferences write.
 */
export const memoryOffPage = internalQuery({
	args: { cursor: v.union(v.string(), v.null()) },
	handler: async (ctx, { cursor }) => {
		const page = await ctx.db
			.query("preferences")
			.paginate({ cursor, numItems: PAGE });
		return {
			continueCursor: page.continueCursor,
			isDone: page.isDone,
			profileIds: page.page
				.filter((p) => p.personalMemoryEnabled === false)
				.map((p) => p.emotionalProfileId),
		};
	},
	returns: v.object({
		continueCursor: v.string(),
		isDone: v.boolean(),
		profileIds: v.array(v.id("emotional_profiles")),
	}),
});

/** Start the memory-off purge for one user. */
export const startMemoryOffPurge = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		await purgeMemoryOff(ctx, emotionalProfileId);
		return null;
	},
	returns: v.null(),
});

/**
 * One-shot backfill: run the memory-off purge for everyone who turned memory
 * off before it existed. Run once per deployment by hand:
 * `bunx convex run memory/purge:backfillMemoryOff '{}'`.
 */
export const backfillMemoryOff = internalAction({
	args: { cursor: v.optional(v.union(v.string(), v.null())) },
	handler: async (ctx, { cursor }) => {
		const page = await ctx.runQuery(internal.memory.purge.memoryOffPage, {
			cursor: cursor ?? null,
		});
		for (const emotionalProfileId of page.profileIds) {
			await ctx.runMutation(internal.memory.purge.startMemoryOffPurge, {
				emotionalProfileId,
			});
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.memory.purge.backfillMemoryOff, {
				cursor: page.continueCursor,
			});
		}
		return null;
	},
	returns: v.null(),
});
