import { v } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import { internalQuery, type QueryCtx } from "../../_generated/server";
import { clientNow, queryNowArg } from "../../lib/queryClock";
import {
	isCrisisSession,
	openMemory,
	readUnderstandings,
	recitable,
} from "../../memory/gate";

const TIMELINE_LIMIT = 40;
const SESSIONS_LIMIT = 20;
const MOOD_LIMIT = 30;
const STATS_LIMIT = 40;

export const getEmotionTimeline = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { access } = await openMemory(
			ctx,
			args.emotionalProfileId,
			"memoryProfileWriter",
			clientNow(args.now)
		);
		const rows = await readUnderstandings(ctx, access, TIMELINE_LIMIT);
		return rows.map((m) => ({
			createdAt: m.createdAt,
			granularLabel: m.granularLabel ?? null,
			intensity: m.intensity,
			primaryEmotion: m.primaryEmotion,
			temporalContext: m.temporalContext ?? null,
			thematicTags: m.thematicTags,
			userLanguageTags: m.userLanguageTags,
		}));
	},
});

export const getRecentSessions = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { access } = await openMemory(
			ctx,
			args.emotionalProfileId,
			"memoryProfileWriter",
			clientNow(args.now)
		);
		const rows = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.order("desc")
			.take(SESSIONS_LIMIT);
		return Promise.all(
			rows
				.filter((s) => !isCrisisSession(s))
				.map(async (s) => ({
					confirmationState: s.confirmationState ?? null,
					createdAt: s.createdAt,
					entryType: s.entryType,
					followUp: recitable(access, s)
						? await readFollowUp(ctx, s._id)
						: null,
					mirrorText: recitable(access, s) ? (s.mirrorText ?? null) : null,
					pathChosen: s.pathChosen ?? null,
					postSessionMood: s.postSessionMood ?? null,
					state: s.state,
				}))
		);
	},
});

export async function readFollowUp(ctx: QueryCtx, sessionId: Id<"sessions">) {
	const cards = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.order("desc")
		.take(5);
	const card = cards.find((c) => c.userResponse);
	if (!card?.userResponse) {
		return null;
	}
	const response = await ctx.db
		.query("follow_up_responses")
		.withIndex("by_card", (q) => q.eq("cardId", card._id))
		.first();
	return {
		answer: card.userResponse,
		heavierChoice: response?.heavierChoice ?? null,
		whatHelped: response?.reflectionText ?? null,
	};
}

export const getMoodDeltas = internalQuery({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		const rows = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.order("desc")
			.take(MOOD_LIMIT);
		return rows
			.filter((s) => s.postSessionMood !== undefined)
			.map((s) => ({
				createdAt: s.createdAt,
				postSessionMood: s.postSessionMood,
			}));
	},
});

export const getConfirmationStats = internalQuery({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		const rows = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.order("desc")
			.take(STATS_LIMIT);

		const confirmation: Record<string, number> = {};
		const tone: Record<string, number> = {};
		for (const s of rows) {
			if (s.confirmationState) {
				confirmation[s.confirmationState] =
					(confirmation[s.confirmationState] ?? 0) + 1;
			}
			if (s.toneUsed) {
				tone[s.toneUsed] = (tone[s.toneUsed] ?? 0) + 1;
			}
		}
		return { confirmation, sampleSize: rows.length, tone };
	},
});

export const readSemanticProfile = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const memory = await openMemory(
			ctx,
			args.emotionalProfileId,
			"memoryProfileWriter",
			clientNow(args.now)
		);
		return {
			corrected: memory.corrected ?? [],
			rendered: memory.profile,
			version: memory.profileVersion,
		};
	},
});
