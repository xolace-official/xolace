import { v } from "convex/values";
import { internalQuery } from "../../_generated/server";
import { clientNow, queryNowArg } from "../../lib/queryClock";
import {
	forReader,
	gateUnderstandings,
	openMemory,
	readUnderstandings,
} from "../../memory/gate";
import type {
	LightPassContext,
	LightPassMetadataRow,
} from "../prompts/reflectionLight";

// =============================================================
// Reflection Agent — TRIGGER QUERIES (Cognition Layer Phase 3).
//
// The bounded internalQueries backing the orchestrator (trigger.ts): the
// light-pass context read and the consolidation activity gate. Kept apart
// from the trigger so that file stays focused on orchestration wiring.
// =============================================================

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const RECENCY_WINDOW = 8;

/** Map a stored metadata row to the prompt's recency shape. */
function toMetadataRow(m: {
	primaryEmotion: string;
	granularLabel?: string;
	intensity: number;
	thematicTags: string[];
	userLanguageTags: string[];
	temporalContext?: string;
	createdAt: number;
}): LightPassMetadataRow {
	return {
		createdAt: m.createdAt,
		granularLabel: m.granularLabel,
		intensity: m.intensity,
		primaryEmotion: m.primaryEmotion,
		temporalContext: m.temporalContext,
		thematicTags: m.thematicTags,
		userLanguageTags: m.userLanguageTags,
	};
}

/**
 * Everything the light pass reads: the just-completed session's Understanding,
 * the current rendered profile (for continuity), and a short recency window.
 */
export const getLightPassContext = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		now: queryNowArg,
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args): Promise<LightPassContext> => {
		// Through the memory gate: a crisis session counts without its words.
		const memory = await openMemory(
			ctx,
			args.emotionalProfileId,
			"memoryProfileWriter",
			clientNow(args.now)
		);
		const justMeta = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();
		// A crisis session never feeds the memory profile (`forReader`).
		const [just] = justMeta
			? forReader(
					memory.access,
					await gateUnderstandings(ctx, memory.access, [justMeta])
				)
			: [];

		const recent = await readUnderstandings(ctx, memory.access, RECENCY_WINDOW);

		return {
			currentProfile: memory.profile,
			justCompleted: just ? toMetadataRow(just) : null,
			// Drop the just-completed row from the recency window (it's shown above).
			recentMetadata: recent
				.filter((m) => m.sessionId !== args.sessionId)
				.map(toMetadataRow),
		};
	},
});

/**
 * The activity gate (doc §3, decision-log #7). Due when, since the last
 * consolidation anchor, the user has >= 5 completed sessions OR >= 7 days have
 * elapsed with >= 1 completed session. Anchor falls back to firstSessionAt,
 * then createdAt, when no consolidation has run yet.
 */
export const getConsolidationGate = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		// When the caller read the clock: a query can't (lib/queryClock.ts).
		now: queryNowArg,
	},
	handler: async (ctx, args): Promise<{ due: boolean }> => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			return { due: false };
		}

		const anchor =
			profile.lastConsolidationAt ??
			profile.firstSessionAt ??
			profile.createdAt;

		// Bounded: the six newest completed sessions is enough to decide >= 5.
		const completed = await ctx.db
			.query("sessions")
			.withIndex("by_profile_state", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("state", "completed")
			)
			.order("desc")
			.take(6);

		const count = completed.filter((s) => s.createdAt > anchor).length;
		const due =
			count >= 5 ||
			(clientNow(args.now) - anchor >= SEVEN_DAYS_MS && count >= 1);
		return { due };
	},
});
