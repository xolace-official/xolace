import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import { ingestEpisode } from "../episodicMemory";

// =============================================================
// MEMORY PURGES (#1075): everything derived follows its sources.
//
// Turning personal memory off purges what was kept: the memory profile, the
// insights written from their sessions, the user's own words in their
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
// Live talks hold a copy of what memory knew; a person has one or two at most,
// among their other sessions still in progress.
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
				talkMemory: undefined,
				talkRecall: undefined,
			});
		}
	}
	const steps = [
		internal.memory.purge.dropDerivedMemory,
		internal.memory.purge.stripUnderstandingWords,
		internal.episodicMemory.purgeAllRepliesForProfile,
	] as const;
	for (const step of steps) {
		await ctx.scheduler.runAfter(0, step, { emotionalProfileId });
	}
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
		if (versions.length === PAGE || insights.length === PAGE) {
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
 * Re-embed every episode of a user. Ingestion decides what each holds, so
 * after memory is turned off this leaves only how each session felt. Every
 * earlier version of each episode goes first: the store keeps a replaced
 * version's text, so replacing alone would keep their words.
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
		for (const sessionId of page.ids) {
			await ingestEpisode(ctx, sessionId, { replacePrior: true });
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.memory.purge.rebuildEpisodes, {
				cursor: page.continueCursor,
				emotionalProfileId,
			});
		}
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
