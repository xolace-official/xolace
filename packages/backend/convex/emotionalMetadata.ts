import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { adjustImportance, DEFAULT_IMPORTANCE } from "./episodicImportance";
import { receivesLetters } from "./letters/pool";
import { requireSessionOwnership } from "./lib/auth";
import { type FollowUpRead, refinedFollowUpRead } from "./lib/followUpCadence";
import { specialtyValidator } from "./lib/specialties";
import {
	followUpReasonCodeValidator,
	safeguardLevelValidator,
	supportNeedValidator,
	triggerTypeValidator,
} from "./lib/validators";
import {
	isInSuggestionCooldown,
	retainedSuggestion,
	SUGGESTION_COOLDOWN_MS,
	type SuggestionInput,
	suggestedSpecialty,
} from "./lib/xolacerSuggestion";
import { personalMemoryOn } from "./memory/gate";

async function resolveSuggestedSpecialty(
	ctx: MutationCtx,
	args: Omit<SuggestionInput, "entryType"> & {
		sessionId: Id<"sessions">;
		emotionalProfileId: Id<"emotional_profiles">;
	}
) {
	const session = await ctx.db.get("sessions", args.sessionId);
	const specialty = suggestedSpecialty({
		...args,
		entryType: session?.entryType ?? "open_prompt",
	});
	if (!specialty) {
		return;
	}

	for (const status of ["requested", "open", "resting"] as const) {
		const live = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_user_and_status", (q) =>
				q.eq("userProfileId", args.emotionalProfileId).eq("status", status)
			)
			.first();
		if (live) {
			return;
		}
	}

	const now = Date.now();
	for await (const row of ctx.db
		.query("emotional_metadata")
		.withIndex("by_profile_createdAt", (q) =>
			q
				.eq("emotionalProfileId", args.emotionalProfileId)
				.gte("createdAt", now - SUGGESTION_COOLDOWN_MS)
		)) {
		if (row.sessionId === args.sessionId) {
			continue;
		}
		if (isInSuggestionCooldown([row], now)) {
			return;
		}
	}

	return specialty;
}

export const store = internalMutation({
	args: {
		aiRequiresFollowUp: v.optional(v.boolean()),
		classifierVersion: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		episodicMatchKeys: v.optional(v.array(v.string())),
		episodicScore: v.optional(v.number()),
		episodicTopScore: v.optional(v.number()),
		followUpReason: v.optional(v.string()),
		followUpReasonCode: v.optional(followUpReasonCodeValidator),
		granularLabel: v.optional(v.string()),
		intensity: v.number(),
		memoryProfileVersion: v.optional(v.number()),
		noFollowUpReason: v.optional(v.string()),
		primaryEmotion: v.string(),
		primaryEmotionConfidence: v.number(),
		profileVersion: v.optional(v.number()),
		riskFlag: v.boolean(),
		safeguardLevel: v.optional(safeguardLevelValidator),
		safeguardTrigger: v.optional(triggerTypeValidator),
		secondaryEmotion: v.optional(v.string()),
		sessionId: v.id("sessions"),
		specificity: v.number(),
		supportNeed: v.optional(supportNeedValidator),
		temporalContext: v.optional(
			v.union(
				v.literal("past_focused"),
				v.literal("present_focused"),
				v.literal("future_focused")
			)
		),
		thematicTags: v.array(v.string()),
		userLanguageTags: v.array(v.string()),
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();

		let suggestion: Awaited<ReturnType<typeof resolveSuggestedSpecialty>>;
		try {
			suggestion = await resolveSuggestedSpecialty(ctx, args);
		} catch (error) {
			console.error("[emotionalMetadata] suggestion resolve failed", error);
		}

		const row = {
			...args,
			suggestedSpecialty: retainedSuggestion(
				suggestion,
				existing?.suggestedSpecialty,
				args.safeguardLevel
			),
			userLanguageTags: (await personalMemoryOn(ctx, args.emotionalProfileId))
				? args.userLanguageTags
				: [],
		};

		if (existing) {
			await ctx.db.patch("emotional_metadata", existing._id, {
				...row,
				...(args.aiRequiresFollowUp === undefined
					? {}
					: {
							followUpReason: args.followUpReason,
							noFollowUpReason: args.noFollowUpReason,
						}),
			});
		} else {
			await ctx.db.insert("emotional_metadata", {
				...row,
				createdAt: Date.now(),
			});
		}
		await scheduleLetterPoolRefresh(ctx, args.emotionalProfileId);
	},
});

async function scheduleLetterPoolRefresh(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	if (await receivesLetters(ctx, emotionalProfileId)) {
		await ctx.scheduler.runAfter(0, internal.letters.pool.refresh, {
			emotionalProfileId,
		});
	}
}

export const replaceForRefinement = internalMutation({
	args: {
		aiRequiresFollowUp: v.optional(v.boolean()),
		classifierVersion: v.string(),
		episodicMatchKeys: v.optional(v.array(v.string())),
		episodicScore: v.optional(v.number()),
		episodicTopScore: v.optional(v.number()),
		followUpReason: v.optional(v.string()),
		followUpReasonCode: v.optional(followUpReasonCodeValidator),
		granularLabel: v.optional(v.string()),
		intensity: v.number(),
		noFollowUpReason: v.optional(v.string()),
		primaryEmotion: v.string(),
		primaryEmotionConfidence: v.number(),
		riskFlag: v.optional(v.boolean()),
		safeguardLevel: v.optional(safeguardLevelValidator),
		safeguardTrigger: v.optional(triggerTypeValidator),
		secondaryEmotion: v.optional(v.string()),
		sessionId: v.id("sessions"),
		specificity: v.number(),
		supportNeed: v.optional(supportNeedValidator),
		temporalContext: v.optional(
			v.union(
				v.literal("past_focused"),
				v.literal("present_focused"),
				v.literal("future_focused")
			)
		),
		thematicTags: v.array(v.string()),
		userLanguageTags: v.array(v.string()),
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();
		if (!existing) {
			return null;
		}

		let followUpRead: FollowUpRead = args.followUpReason
			? { followUpReason: args.followUpReason }
			: {};
		if (
			args.aiRequiresFollowUp !== undefined &&
			args.followUpReasonCode !== undefined
		) {
			followUpRead = refinedFollowUpRead(existing, {
				aiRequiresFollowUp: args.aiRequiresFollowUp,
				followUpReason: args.followUpReason,
				followUpReasonCode: args.followUpReasonCode,
				noFollowUpReason: args.noFollowUpReason,
			});
		}

		await ctx.db.patch("emotional_metadata", existing._id, {
			...(args.safeguardLevel === undefined
				? {}
				: {
						riskFlag: args.riskFlag ?? existing.riskFlag,
						safeguardLevel: args.safeguardLevel,
						safeguardTrigger: args.safeguardTrigger,
					}),
			classifierVersion: args.classifierVersion,
			granularLabel: args.granularLabel,
			intensity: args.intensity,
			primaryEmotion: args.primaryEmotion,
			primaryEmotionConfidence: args.primaryEmotionConfidence,
			secondaryEmotion: args.secondaryEmotion,
			specificity: args.specificity,
			temporalContext: args.temporalContext,
			thematicTags: args.thematicTags,
			userLanguageTags: (await personalMemoryOn(
				ctx,
				existing.emotionalProfileId
			))
				? args.userLanguageTags
				: [],
			...(args.supportNeed === undefined
				? {}
				: { supportNeed: args.supportNeed }),
			...(args.episodicMatchKeys === undefined
				? {}
				: {
						episodicMatchKeys: args.episodicMatchKeys,
						episodicScore: args.episodicScore,
						episodicTopScore: args.episodicTopScore,
					}),
			...(existing.initialConfidence === undefined
				? { initialConfidence: existing.primaryEmotionConfidence }
				: {}),
			...followUpRead,
		});
		await scheduleLetterPoolRefresh(ctx, existing.emotionalProfileId);
		return null;
	},
	returns: v.null(),
});

export const adjustEpisodicImportance = internalMutation({
	args: {
		feedback: v.union(
			v.literal("confirmed"),
			v.literal("refined"),
			v.literal("gave_up"),
			v.literal("abandoned")
		),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args): Promise<{ changed: boolean }> => {
		const metadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();
		if (!metadata) {
			return { changed: false };
		}

		const current = metadata.episodicImportance ?? DEFAULT_IMPORTANCE;
		const next = adjustImportance(metadata.episodicImportance, args.feedback);
		if (next === current) {
			return { changed: false };
		}

		await ctx.db.patch("emotional_metadata", metadata._id, {
			episodicImportance: next,
		});
		return { changed: true };
	},
});

const emotionalMetadataDocValidator = v.object({
	_creationTime: v.number(),
	_id: v.id("emotional_metadata"),
	classifierVersion: v.string(),
	createdAt: v.number(),
	emotionalProfileId: v.id("emotional_profiles"),
	episodicImportance: v.optional(v.number()),
	episodicMatchKeys: v.optional(v.array(v.string())),
	episodicScore: v.optional(v.number()),
	episodicTopScore: v.optional(v.number()),
	followUpReason: v.optional(v.string()),
	granularLabel: v.optional(v.string()),
	initialConfidence: v.optional(v.number()),
	intensity: v.number(),
	memoryProfileVersion: v.optional(v.number()),
	primaryEmotion: v.string(),
	primaryEmotionConfidence: v.number(),
	profileVersion: v.optional(v.number()),
	reclassifiedAt: v.optional(v.number()),
	riskFlag: v.boolean(),
	safeguardLevel: v.optional(safeguardLevelValidator),
	safeguardTrigger: v.optional(triggerTypeValidator),
	secondaryEmotion: v.optional(v.string()),
	sessionId: v.id("sessions"),
	specificity: v.number(),
	suggestedSpecialty: v.optional(specialtyValidator),
	supportNeed: v.optional(supportNeedValidator),
	temporalContext: v.optional(
		v.union(
			v.literal("past_focused"),
			v.literal("present_focused"),
			v.literal("future_focused")
		)
	),
	thematicTags: v.array(v.string()),
	userLanguageTags: v.array(v.string()),
});

/**
 * Get emotional metadata for a session (with ownership check).
 * @deprecated No current client calls it: the old session details screen read
 * it.
 */
// DEPRECATED(remove-after: app >= first version without the old session details screen): old
// builds still read it.
export const getBySession = query({
	args: {
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		await requireSessionOwnership(ctx, args.sessionId);

		const row = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();
		if (!row) {
			return null;
		}
		const {
			aiRequiresFollowUp: _flag,
			followUpReasonCode: _code,
			noFollowUpReason: _no,
			...shown
		} = row;
		return shown;
	},
	returns: v.union(emotionalMetadataDocValidator, v.null()),
});

export const getBySessionInternal = internalQuery({
	args: {
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) =>
		await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique(),
});

export const getRecentByProfile = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		limit: v.optional(v.number()),
	},
	handler: async (ctx, args) => {
		const limit = args.limit ?? 10;

		return await ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_theme", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.order("desc")
			.take(limit);
	},
});
