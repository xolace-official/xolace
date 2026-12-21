import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { purgeSessionlessCardsBefore } from "../followUps/erasure";
import { purgeLettersPastCutoff } from "../letters/retention";
import { purgeSessions } from "../lib/sessionCascade";
import { isBuiltBefore } from "../memory/purge";
import {
	RETENTION_TIERS,
	type RetentionTier,
	retentionCutoff,
	sessionsBefore,
} from "../privacy/retentionCutoff";

const tierValidator = v.union(v.literal("6_months"), v.literal("1_year"));

const BATCH_SIZE = 50;
const PREFS_PAGE_SIZE = 100;

function nextTier(tier: RetentionTier): RetentionTier | null {
	const idx = RETENTION_TIERS.indexOf(tier);
	return idx >= 0 && idx < RETENTION_TIERS.length - 1
		? RETENTION_TIERS[idx + 1]
		: null;
}

export async function purgeProfilePastCutoff(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	cutoff: number
): Promise<{ more: boolean; moreCards: boolean; moreSessions: boolean }> {
	const oldSessions = await sessionsBefore(
		ctx.db,
		emotionalProfileId,
		cutoff
	).take(BATCH_SIZE);

	await purgeSessions(ctx, emotionalProfileId, oldSessions);
	if (oldSessions.length > 0) {
		await ctx.scheduler.runAfter(
			0,
			internal.compounding.unlocks.dropColdUnlocks,
			{
				profileId: emotionalProfileId,
			}
		);
	}

	const profileRow = await ctx.db.get("emotional_profiles", emotionalProfileId);
	const oldProfileVersions = await ctx.db
		.query("semantic_profiles")
		.withIndex("by_profile_version", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.take(BATCH_SIZE);
	let deletedVersions = 0;
	for (const version of oldProfileVersions) {
		const current = version._id === profileRow?.currentSemanticProfileId;
		if (current ? isBuiltBefore(version, cutoff) : version.createdAt < cutoff) {
			if (current) {
				await ctx.db.patch("emotional_profiles", emotionalProfileId, {
					currentSemanticProfileId: undefined,
				});
			}
			await ctx.db.delete("semantic_profiles", version._id);
			deletedVersions += 1;
		}
	}

	const oldStretches = await ctx.db
		.query("compounding_stretches")
		.withIndex("by_emotionalProfileId_and_endedAt", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.gte("endedAt", 0)
				.lt("endedAt", cutoff)
		)
		.take(BATCH_SIZE);
	for (const stretch of oldStretches) {
		await ctx.db.delete("compounding_stretches", stretch._id);
	}

	const oldInsights = await ctx.db
		.query("steadiness_insights")
		.withIndex("by_emotionalProfileId_and_oldestCitedAt", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).lt("oldestCitedAt", cutoff)
		)
		.take(BATCH_SIZE);
	for (const insight of oldInsights) {
		await ctx.db.delete("steadiness_insights", insight._id);
	}

	const feedbackRecords = await ctx.db
		.query("feedback")
		.withIndex("by_profile_and_created", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).lt("createdAt", cutoff)
		)
		.take(BATCH_SIZE);
	for (const record of feedbackRecords) {
		await ctx.db.delete("feedback", record._id);
	}

	const moreCards = await purgeSessionlessCardsBefore(
		ctx,
		emotionalProfileId,
		cutoff
	);

	const moreLetters = await purgeLettersPastCutoff(
		ctx,
		emotionalProfileId,
		cutoff,
		Date.now()
	);

	const moreSessions = oldSessions.length === BATCH_SIZE;
	return {
		more:
			moreSessions ||
			deletedVersions === BATCH_SIZE ||
			oldStretches.length === BATCH_SIZE ||
			oldInsights.length === BATCH_SIZE ||
			feedbackRecords.length === BATCH_SIZE ||
			moreCards ||
			moreLetters,
		moreCards,
		moreSessions,
	};
}

/**
 * Processes one retention tier per invocation (Convex allows only one
 * paginated query per mutation) and self-reschedules to continue.
 */
export const enforce = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
		sessionWorkPending: v.optional(v.boolean()),
		tier: v.optional(tierValidator),
	},
	handler: async (ctx, args) => {
		const tier: RetentionTier = args.tier ?? RETENTION_TIERS[0];
		const cursor = args.cursor ?? null;
		const priorPending = args.sessionWorkPending ?? false;

		const {
			page: prefs,
			isDone,
			continueCursor,
		} = await ctx.db
			.query("preferences")
			.withIndex("by_retention", (q) => q.eq("dataRetentionPreference", tier))
			.paginate({ cursor, numItems: PREFS_PAGE_SIZE });

		const cutoff = retentionCutoff(tier, Date.now());
		let moreSessionWork = priorPending;

		for (const pref of prefs) {
			// Cards without a session have no session cascade to take them, so
			// a full batch of them resumes this tier as sessions do.
			const { moreCards, moreSessions } = await purgeProfilePastCutoff(
				ctx,
				pref.emotionalProfileId,
				cutoff
			);
			if (moreSessions || moreCards) {
				moreSessionWork = true;
			}
		}

		if (!isDone) {
			await ctx.scheduler.runAfter(0, internal.jobs.dataRetention.enforce, {
				cursor: continueCursor,
				sessionWorkPending: moreSessionWork,
				tier,
			});
			return;
		}

		if (moreSessionWork) {
			await ctx.scheduler.runAfter(0, internal.jobs.dataRetention.enforce, {
				cursor: null,
				tier,
			});
			return;
		}

		const next = nextTier(tier);
		if (next) {
			await ctx.scheduler.runAfter(0, internal.jobs.dataRetention.enforce, {
				cursor: null,
				tier: next,
			});
		}
	},
});
