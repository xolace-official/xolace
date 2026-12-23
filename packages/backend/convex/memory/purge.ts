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
import { forgetExperiment } from "../kits/experimentCard";
import { memorySetting } from "./gate";
import { drainMemoryProfile } from "./profileStore";

const PAGE = 100;
const REBUILD_PAGE = 25;
const MAX_REBUILD_TRIES = 4;
const REBUILD_RETRY_MS = 30_000;
const REBUILD_BACKOFF = 4;
const REBUILD_SLOW_RETRY_MS = 6 * 60 * 60 * 1000;
const LIVE_SESSIONS = 50;

export async function purgeMemoryOff(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	await ctx.db.patch("emotional_profiles", emotionalProfileId, {
		currentSemanticProfileId: undefined,
		frequentWords: undefined,
	});
	await drainMemoryProfile(ctx, emotionalProfileId);
	const liveTalks = await ctx.db
		.query("sessions")
		.withIndex("by_profile_state", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).eq("state", "initiated")
		)
		.order("desc")
		.take(LIVE_SESSIONS);
	for (const talk of liveTalks) {
		if (
			talk.talkMemory !== undefined ||
			talk.talkRecall !== undefined ||
			talk.talkKit !== undefined
		) {
			await ctx.db.patch("sessions", talk._id, {
				talkCheckIn: undefined,
				talkKit: undefined,
				talkMemory: undefined,
				talkRecall: undefined,
			});
		}
	}
	const steps = [
		internal.memory.purge.dropDerivedMemory,
		internal.memory.purge.stripUnderstandingWords,
		internal.episodicMemory.purgeAllRepliesForProfile,
		internal.memory.items.dropItemsForMemoryOff,
	] as const;
	for (const step of steps) {
		await ctx.scheduler.runAfter(0, step, { emotionalProfileId });
	}
	await ctx.scheduler.runAfter(0, internal.memory.purge.clearFollowUpAnchors, {
		before: Date.now(),
		emotionalProfileId,
	});
	await ctx.scheduler.runAfter(0, internal.memory.purge.rebuildEpisodes, {
		emotionalProfileId,
	});
	await ctx.scheduler.runAfter(0, internal.memory.purge.clearTalkKits, {
		before: Date.now(),
		emotionalProfileId,
		generation: (await memorySetting(ctx, emotionalProfileId)).generation,
	});
}

/**
 * Clears the kit item each Talk's recall matched to their words
 * (`sessions.talkKit`, #1250), live or ended: with memory off nothing keeps a
 * trace of what recall found. Pages through every session of theirs. A lock
 * stamped in a later memory generation than `generation` (memory off's: both
 * off and on bump it) is from memory back on, and stays, so the conversation
 * keeps its one kit item; a lock with no generation goes by `at` against
 * `before`.
 */
export const clearTalkKits = internalMutation({
	args: {
		before: v.optional(v.number()),
		cursor: v.optional(v.union(v.string(), v.null())),
		emotionalProfileId: v.id("emotional_profiles"),
		generation: v.optional(v.number()),
	},
	handler: async (ctx, { before, cursor, emotionalProfileId, generation }) => {
		const page = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.paginate({ cursor: cursor ?? null, numItems: PAGE });
		for (const talk of page.page) {
			const lock = talk.talkKit;
			const newer =
				lock?.generation !== undefined && generation !== undefined
					? lock.generation > generation
					: lock?.at !== undefined && before !== undefined && lock.at > before;
			if (lock !== undefined && !newer) {
				await ctx.db.patch("sessions", talk._id, { talkKit: undefined });
			}
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.memory.purge.clearTalkKits, {
				before,
				cursor: page.continueCursor,
				emotionalProfileId,
				generation,
			});
		}
		return null;
	},
	returns: v.null(),
});

export const isBuiltBefore = (
	version: Doc<"semantic_profiles">,
	cutoff: number
) => (version.updatedAt ?? version.createdAt) < cutoff;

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
			await forgetExperiment(ctx, card);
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
 * Every earlier version of each episode goes first: the store keeps a replaced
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

export const startMemoryOffPurge = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		await purgeMemoryOff(ctx, emotionalProfileId);
		return null;
	},
	returns: v.null(),
});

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
