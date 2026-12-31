import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import {
	internalMutation,
	internalQuery,
	mutation,
	query,
} from "./_generated/server";
import { awardAchievement } from "./achievements/award";
import { memoryConnected } from "./ai/routing";
import { captureKeptQuestion } from "./keptQuestions/analytics";
import { spendKept } from "./keptQuestions/keep";
import { isCalm } from "./keptQuestions/offer";
import { keptQuestionsEnabled } from "./keptQuestions/switch";
import { requireAuth, requireSessionOwnership } from "./lib/auth";
import { deriveClaimStrength } from "./lib/claimStrength";
import {
	abandonRequiresFollowUp,
	classifierFlaggedFollowUp,
	computeRequiresFollowUp,
	followUpDecisionSource,
} from "./lib/followUpCadence";
import { hasPremium } from "./lib/premium";
import { clientNow, gateNow, queryNowArg } from "./lib/queryClock";
import { rateLimiter, SESSION_INITIATE_LIMITS_PLUS } from "./lib/rateLimits";
import { purgeSessions } from "./lib/sessionCascade";
import {
	ERROR_CODES,
	REFLECTION_INPUT_MAX_CHARS,
	REFLECTION_MAX_TEXTURES,
} from "./lib/shared";
import { getDayOfWeek, getTimeOfDay } from "./lib/timeOfDay";
import {
	confirmationStateValidator,
	entryTypeValidator,
	mirrorToneValidator,
	pathChosenValidator,
	postSessionMoodValidator,
	resourceValidator,
	sessionErrorCodeValidator,
} from "./lib/validators";
import { withFreeArg } from "./paths/freeWeek";
import { queueKindling } from "./paths/settingUp";
import { isFlagged } from "./pieces/kindling";
import schema from "./schema";
import { keptOpening, openingValidator } from "./sessions/opening";
import { recordActivity } from "./streaks/activityLog";
import { finalizeTalk } from "./talk/session";

const ABANDON_THRESHOLD_MS = 30 * 60 * 1000;
const TALK_MIRROR_WAIT_MS = 24 * 60 * 60 * 1000;

const MAX_RAW_INPUT = REFLECTION_INPUT_MAX_CHARS;
const MAX_TEXTURE_CHARS = 32;

export function checkedTextures(
	textures: readonly string[] | undefined
): string[] | undefined {
	if (textures === undefined) {
		return;
	}
	const words = [...new Set(textures.map((t) => t.trim()))].filter(Boolean);
	if (
		words.length > REFLECTION_MAX_TEXTURES ||
		words.some((w) => w.length > MAX_TEXTURE_CHARS)
	) {
		throw new ConvexError({
			code: "invalid_textures",
			max: REFLECTION_MAX_TEXTURES,
		});
	}
	return words.length > 0 ? words : undefined;
}

const TERMINAL_STATES = new Set(["completed", "abandoned"]);

const sessionDocValidator = v.object({
	...schema.tables.sessions.validator.fields,
	_creationTime: v.number(),
	_id: v.id("sessions"),
});

async function finalizeFollowUp(
	ctx: MutationCtx,
	session: Doc<"sessions">,
	requiresFollowUp: boolean
): Promise<void> {
	const metadata = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.unique();
	const followUpDecidedBy = followUpDecisionSource({
		classifierFlagged: classifierFlaggedFollowUp(metadata),
		confirmationState: session.confirmationState,
		escalationTriggered: session.escalationTriggered,
		requiresFollowUp,
	});
	if (
		session.requiresFollowUp !== requiresFollowUp ||
		session.followUpDecidedBy !== followUpDecidedBy
	) {
		await ctx.db.patch("sessions", session._id, {
			followUpDecidedBy,
			requiresFollowUp,
		});
	}
	if (requiresFollowUp && !session.followUpWorkflowId) {
		await ctx.scheduler.runAfter(0, internal.followUps.startFollowUpWorkflow, {
			sessionId: session._id,
		});
	}
}

async function finalizeCompletion(
	ctx: MutationCtx,
	session: Doc<"sessions">,
	opts: {
		pathCompleted: boolean;
		pathChosen?: Doc<"sessions">["pathChosen"];
		stranded?: boolean;
		withFree?: boolean;
	}
): Promise<void> {
	const now = Date.now();

	await ctx.db.patch("sessions", session._id, {
		pathCompleted: opts.pathCompleted,
		state: "completed",
		...(opts.pathChosen ? { pathChosen: opts.pathChosen } : {}),
		completedAt: now,
		sessionDuration: now - session.createdAt,
		updatedAt: now,
	});

	await recordActivity(ctx, {
		actionType: "reflect",
		emotionalProfileId: session.emotionalProfileId,
		timestamp: now,
	});

	const pathChosen = opts.pathChosen ?? session.pathChosen;
	if (session.entryType === "talk") {
		await awardAchievement(ctx, session.emotionalProfileId, "first-talk", now);
	}
	if (pathChosen === "solo" && opts.pathCompleted && session.exerciseId) {
		await awardAchievement(ctx, session.emotionalProfileId, "sat-with-it", now);
		await awardAchievement(
			ctx,
			session.emotionalProfileId,
			"first-exercise",
			now
		);
	}

	const requiresFollowUp = computeRequiresFollowUp({
		confirmationState: session.confirmationState,
		escalationTriggered: session.escalationTriggered,
		storedFlag: session.requiresFollowUp,
	});
	const mayCompound = !opts.stranded && session.kept !== false;
	await ctx.scheduler.runAfter(0, internal.compounding.stretches.evaluate, {
		profileId: session.emotionalProfileId,
		sessionId: session._id,
		...(mayCompound && !requiresFollowUp && !session.followUpWorkflowId
			? { startFollowUp: true }
			: {}),
	});

	// No follow-up workflow runs for one left behind, so nothing else settles its offer.
	if (opts.stranded && !requiresFollowUp && keptQuestionsEnabled()) {
		await ctx.scheduler.runAfter(0, internal.keptQuestions.offer.settle, {
			sessionId: session._id,
		});
	}

	await ctx.scheduler.runAfter(
		0,
		internal.jobs.profileStats.updateAfterSession,
		{
			emotionalProfileId: session.emotionalProfileId,
			sessionId: session._id,
		}
	);
	await ctx.scheduler.runAfter(
		0,
		internal.ai.reflectionAgent.trigger.onSessionComplete,
		{
			emotionalProfileId: session.emotionalProfileId,
			sessionId: session._id,
		}
	);
	if (opts.pathCompleted && pathChosen) {
		await queueKindling(ctx, session.emotionalProfileId, session._id, {
			withFree: opts.withFree,
		});
	}

	await finalizeFollowUp(ctx, session, requiresFollowUp);
}

async function applyPostSessionFeedback(
	ctx: MutationCtx,
	session: Doc<"sessions">,
	feedback: {
		contributedReflection?: boolean;
		postSessionMood?: Doc<"sessions">["postSessionMood"];
		moodPosition?: number;
	},
	evaluating = false
): Promise<void> {
	await ctx.db.patch("sessions", session._id, {
		...(feedback.contributedReflection === undefined
			? {}
			: { contributedReflection: feedback.contributedReflection }),
		...(feedback.postSessionMood
			? { postSessionMood: feedback.postSessionMood }
			: {}),
		...(feedback.moodPosition === undefined
			? {}
			: { moodPosition: feedback.moodPosition }),
		updatedAt: Date.now(),
	});

	if (feedback.postSessionMood && !evaluating) {
		await ctx.scheduler.runAfter(0, internal.compounding.stretches.evaluate, {
			profileId: session.emotionalProfileId,
		});
	}

	if (
		feedback.contributedReflection &&
		session.contributedReflection !== true
	) {
		await ctx.scheduler.runAfter(
			0,
			internal.jobs.reflectionAnonymizer.anonymize,
			{
				sessionId: session._id,
			}
		);
		await awardAchievement(
			ctx,
			session.emotionalProfileId,
			"shared-reflection"
		);
	}
}

/**
 * Create a new session in "initiated" state. Rate limited to 2 sessions per
 * hour per profile (10/hour on Plus).
 */
export const initiate = mutation({
	args: {
		/**
		 * Who sent it: their Clerk user ID. A phone with no connection keeps this call, and
		 * sends it later as whoever is signed in by then. Older apps don't say.
		 */
		clerkUserId: v.optional(v.string()),
		entryType: entryTypeValidator,
		fromEntryId: v.optional(v.id("library_entries")),
		opening: v.optional(openingValidator),
		sessionMode: v.optional(v.union(v.literal("day"), v.literal("night"))),
	},
	handler: async (ctx, args) => {
		const { identity, profile } = await requireAuth(ctx);
		if (args.clerkUserId && args.clerkUserId !== identity.subject) {
			throw new ConvexError({
				code: ERROR_CODES.chatWrongAccount,
				message: "Someone else is signed in",
			});
		}
		const now = Date.now();
		if (args.entryType === "talk") {
			throw new ConvexError({ code: "not_a_talk" });
		}

		const premium = await hasPremium(ctx, profile);
		await rateLimiter.limit(ctx, "sessionInitiate", {
			key: profile._id,
			throws: true,
			...(premium ? { config: SESSION_INITIATE_LIMITS_PLUS } : {}),
		});

		const fromEntry = args.fromEntryId
			? await ctx.db.get("library_entries", args.fromEntryId)
			: null;
		const opening = keptOpening(args.opening);

		const sessionId = await ctx.db.insert("sessions", {
			emotionalProfileId: profile._id,
			entryType: args.entryType,
			kept: true,
			state: "initiated",
			...(args.sessionMode ? { sessionMode: args.sessionMode } : {}),
			...(fromEntry?.active ? { fromEntryId: fromEntry._id } : {}),
			...(opening ? { opening } : {}),
			createdAt: now,
			updatedAt: now,
		});

		return sessionId;
	},
	returns: v.id("sessions"),
});

/** Submit user input. Transitions initiated → processing and schedules AI. */
export const submitInput = mutation({
	args: {
		freezeDuration: v.optional(v.number()),
		freezeOccurred: v.boolean(),
		inputDuration: v.optional(v.number()),
		rawInput: v.string(),
		/** @deprecated derived from rawInput server-side; value ignored */
		rawInputLength: v.optional(v.number()),
		// DEPRECATED(remove-after: app >= next shipped build): the server no longer
		// trusts these. `rawText` must equal `rawInput` (a tampered client could
		// send different text than it stored), and `rawInputLength` is derivable —
		// both are now derived from `rawInput` server-side. Optional so a future
		// client can stop sending them; their values are ignored.
		/** @deprecated derived from rawInput server-side; value ignored */
		rawText: v.optional(v.string()),
		sessionId: v.id("sessions"),
		/** The feeling words picked on the write screen, at most REFLECTION_MAX_TEXTURES. */
		textures: v.optional(v.array(v.string())),
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);
		const textures = checkedTextures(args.textures);

		if (session.state !== "initiated") {
			throw new Error(`Cannot submit input in state "${session.state}"`);
		}
		if (session.entryType === "talk") {
			throw new ConvexError({ code: "not_a_talk" });
		}

		if (args.rawInput.length > MAX_RAW_INPUT) {
			throw new ConvexError({
				code: "input_too_long",
				max: MAX_RAW_INPUT,
			});
		}

		const rawText = args.rawInput;
		const now = new Date();

		await ctx.db.patch("sessions", args.sessionId, {
			dayOfWeek: getDayOfWeek(now),
			freezeDuration: args.freezeDuration,
			freezeOccurred: args.freezeOccurred,
			inputDuration: args.inputDuration,
			processingStage: undefined,
			rawInput: rawText,
			rawInputLength: rawText.length,
			state: "processing",
			...(textures && { textures }),
			timeOfDay: getTimeOfDay(now),
			updatedAt: now.getTime(),
		});
		await spendKept(ctx, session);

		await ctx.scheduler.runAfter(0, internal.ai.process.generateMirror, {
			rawText,
			sessionId: args.sessionId,
		});

		return null;
	},
	returns: v.null(),
});

/** User confirms the mirror. → confirmed */
export const confirmMirror = mutation({
	args: {
		confirmationState: confirmationStateValidator,
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);

		if (session.state !== "mirror_delivered") {
			throw new Error(`Cannot confirm mirror in state "${session.state}"`);
		}

		await ctx.db.patch("sessions", args.sessionId, {
			confirmationState: args.confirmationState,
			state: "confirmed",
			updatedAt: Date.now(),
		});

		const metadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();
		const matchedKeys = metadata?.episodicMatchKeys ?? [];
		if (matchedKeys.length > 0) {
			const feedback =
				session.gapNamed === true && !memoryConnected(metadata ?? {})
					? "gave_up"
					: args.confirmationState;
			await ctx.scheduler.runAfter(
				0,
				internal.episodicMemory.applyMemoryFeedback,
				{ feedback, matchedKeys }
			);
		}

		return null;
	},
	returns: v.null(),
});

/** User selects a path (solo/peers/exit). → path_selected */
export const selectPath = mutation({
	args: {
		pathChosen: pathChosenValidator,
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const { profile, session } = await requireSessionOwnership(
			ctx,
			args.sessionId
		);

		if (session.state !== "confirmed") {
			throw new Error(`Cannot select path in state "${session.state}"`);
		}

		await ctx.db.patch("sessions", args.sessionId, {
			pathChosen: args.pathChosen,
			state: "path_selected",
			updatedAt: Date.now(),
		});

		if (args.pathChosen === "peers" && (await hasPremium(ctx, profile))) {
			await ctx.scheduler.runAfter(
				0,
				internal.reflectionsRag.computeSemanticMatches,
				{ sessionId: args.sessionId }
			);
		}

		return null;
	},
	returns: v.null(),
});

/** Start a path (e.g. begin exercise). → path_in_progress */
export const startPath = mutation({
	args: {
		exerciseId: v.optional(v.id("exercises")),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);

		if (session.state !== "path_selected") {
			throw new Error(`Cannot start path in state "${session.state}"`);
		}

		await ctx.db.patch("sessions", args.sessionId, {
			exerciseId: args.exerciseId,
			state: "path_in_progress",
			updatedAt: Date.now(),
		});

		return null;
	},
	returns: v.null(),
});

/** Complete an activity path (solo/peers). → completed. */
export const completePath = mutation({
	args: {
		// Deprecated — 1.6.x clients send post-session feedback inline; newer
		// clients use `recordPostSessionFeedback`. Remove once old app versions
		// age out of the store.
		contributedReflection: v.optional(v.boolean()),
		pathCompleted: v.boolean(),
		postSessionMood: v.optional(postSessionMoodValidator),
		sessionId: v.id("sessions"),
		withFree: withFreeArg,
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);

		const hasLegacyFeedback =
			args.contributedReflection !== undefined ||
			args.postSessionMood !== undefined;
		const legacyFeedback = {
			contributedReflection: args.contributedReflection,
			postSessionMood: args.postSessionMood,
		};

		// Idempotent for already-completed sessions: the abandoned-session cron
		// reconciles stranded path_selected / path_in_progress sessions to
		// completed, and a 1.6.x client still sitting on session-end then retries
		// completePath — that retry must not dead-end. Still honor its feedback.
		if (session.state === "completed") {
			if (hasLegacyFeedback) {
				await applyPostSessionFeedback(ctx, session, legacyFeedback);
			}
			return null;
		}

		if (
			session.state !== "path_in_progress" &&
			session.state !== "path_selected" &&
			session.state !== "confirmed"
		) {
			throw new Error(`Cannot complete path in state "${session.state}"`);
		}

		const pathCompleted =
			session.state === "confirmed" ? false : args.pathCompleted;

		await finalizeCompletion(ctx, session, {
			pathCompleted,
			withFree: args.withFree,
		});

		if (hasLegacyFeedback) {
			await applyPostSessionFeedback(ctx, session, legacyFeedback, true);
		}

		return null;
	},
	returns: v.null(),
});

/**
 * Record optional post-session enrichment (mood + peer-pool contribution) onto
 * an already-completed session. Idempotent; safe to skip entirely.
 */
export const recordPostSessionFeedback = mutation({
	args: {
		contributedReflection: v.optional(v.boolean()),
		/** The slider's exact position, 0 heavier … 1 lighter. Newer clients only. */
		moodPosition: v.optional(v.number()),
		postSessionMood: v.optional(postSessionMoodValidator),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);

		if (
			args.moodPosition !== undefined &&
			!(args.moodPosition >= 0 && args.moodPosition <= 1)
		) {
			throw new ConvexError({ code: "mood_position_out_of_range" });
		}

		if (session.state !== "completed") {
			throw new Error(
				`Cannot record post-session feedback in state "${session.state}"`
			);
		}

		await applyPostSessionFeedback(ctx, session, {
			contributedReflection: args.contributedReflection,
			moodPosition: args.moodPosition,
			postSessionMood: args.postSessionMood,
		});

		return null;
	},
	returns: v.null(),
});

/**
 * Direct complete for the "exit" path, straight from `confirmed`. → completed.
 */
export const completeSession = mutation({
	args: {
		sessionId: v.id("sessions"),
		withFree: withFreeArg,
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);

		if (session.state !== "confirmed") {
			throw new Error(`Cannot complete session in state "${session.state}"`);
		}

		await finalizeCompletion(ctx, session, {
			pathChosen: "exit",
			pathCompleted: true,
			withFree: args.withFree,
		});

		return null;
	},
	returns: v.null(),
});

/** Retry a failed session. → processing, re-schedule AI. */
export const retrySession = mutation({
	args: {
		// DEPRECATED(remove-after: app >= next shipped build): retry now reprocesses
		// the text already stored on the session (session.rawInput), not a client
		// arg — a retry should re-run what the user actually submitted, and a
		// tampered client shouldn't be able to swap in different text on retry.
		// Optional so a future client can stop sending it; value ignored.
		/** @deprecated retry reprocesses session.rawInput; value ignored */
		rawText: v.optional(v.string()),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);

		if (session.state !== "error") {
			throw new Error(`Cannot retry session in state "${session.state}"`);
		}

		if (!session.rawInput) {
			throw new Error("Cannot retry a session with no stored input");
		}

		const lastTurn = await ctx.db
			.query("session_turns")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.order("desc")
			.first();
		if (lastTurn && !lastTurn.revisedMirrorText) {
			// Their "Say more" was never answered: the entry alone would lose what they added.
			await backToProcessing(ctx, args.sessionId);
			await ctx.scheduler.runAfter(0, internal.ai.clarify.handleClarification, {
				sessionId: args.sessionId,
				turnNumber: lastTurn.turnNumber,
			});
			return null;
		}

		await reprocess(ctx, args.sessionId, session.rawInput);

		return null;
	},
	returns: v.null(),
});

const backToProcessing = (ctx: MutationCtx, sessionId: Id<"sessions">) =>
	ctx.db.patch("sessions", sessionId, {
		errorCode: undefined,
		errorMessage: undefined,
		processingStage: undefined,
		state: "processing",
		updatedAt: Date.now(),
	});

async function reprocess(
	ctx: MutationCtx,
	sessionId: Id<"sessions">,
	rawText: string
) {
	await backToProcessing(ctx, sessionId);
	await ctx.scheduler.runAfter(0, internal.ai.process.generateMirror, {
		rawText,
		sessionId,
	});
}

export const retryMirrorLater = internalMutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (
			session?.talkMirrorLater &&
			session.state === "error" &&
			session.rawInput
		) {
			await reprocess(ctx, sessionId, session.rawInput);
		}
		return null;
	},
	returns: v.null(),
});

/** Abandon a session (user left). */
export const abandon = mutation({
	args: {
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);

		if (TERMINAL_STATES.has(session.state)) {
			throw new Error(
				`Cannot abandon session in terminal state "${session.state}"`
			);
		}

		if (session.entryType === "talk" && session.state === "initiated") {
			await finalizeTalk(ctx, session);
			return null;
		}

		await ctx.db.patch("sessions", args.sessionId, {
			state: "abandoned",
			updatedAt: Date.now(),
		});

		await finalizeFollowUp(ctx, session, abandonRequiresFollowUp(session));

		return null;
	},
	returns: v.null(),
});

/** Find a resumable (non-terminal) session for the current profile. */
export const getActive = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);

		const nonTerminalStates = [
			"initiated",
			"input_received",
			"processing",
			"mirror_delivered",
			"confirmed",
			"path_selected",
			"path_in_progress",
			"error",
		] as const;

		let latest: Doc<"sessions"> | null = null;
		for (const state of nonTerminalStates) {
			const session = await ctx.db
				.query("sessions")
				.withIndex("by_profile_state", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("state", state)
				)
				.order("desc")
				.first();

			if (session?.talkMirrorLater) {
				continue;
			}
			if (
				session &&
				(!latest || session._creationTime > latest._creationTime)
			) {
				latest = session;
			}
		}

		return latest;
	},
	returns: v.union(sessionDocValidator, v.null()),
});

/** Get a single session by ID (with ownership check). */
export const getById = query({
	args: {
		now: queryNowArg,
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);
		return {
			...session,
			claimStrength: await deriveClaimStrength(
				ctx,
				session,
				clientNow(args.now)
			),
		};
	},
	returns: v.object({
		...sessionDocValidator.fields,
		claimStrength: v.union(
			v.literal("reaching"),
			v.literal("holding"),
			v.literal("measured"),
			v.literal("confident"),
			v.null()
		),
	}),
});

/** Paginated timeline of sessions for the current profile. */
export const listByProfile = query({
	args: {
		paginationOpts: paginationOptsValidator,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		return await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.paginate(args.paginationOpts);
	},
	returns: v.object({
		continueCursor: v.string(),
		isDone: v.boolean(),
		page: v.array(sessionDocValidator),
	}),
});

const FREE_TIMELINE_WINDOW_DAYS = 30;
const FREE_TIMELINE_WINDOW_MS = FREE_TIMELINE_WINDOW_DAYS * 24 * 60 * 60 * 1000;

// Bucketed to the start of the UTC day so the cutoff stays constant across a
// single pagination session — usePaginatedQuery requires paginated queries to
// be a deterministic function of their args (excluding paginationOpts); a raw
// clock here would drift between the first page and later loadMore calls
// and invalidate the cursor ("InvalidCursor: ... from a different query").
function getFreeTimelineWindowStart(now: number): number {
	const cutoff = new Date(now - FREE_TIMELINE_WINDOW_MS);
	return Date.UTC(
		cutoff.getUTCFullYear(),
		cutoff.getUTCMonth(),
		cutoff.getUTCDate()
	);
}

/**
 * Paginated timeline entries enriched with emotional metadata. Only returns
 * sessions that have a mirror.
 */
export const listForTimeline = query({
	args: {
		now: queryNowArg,
		paginationOpts: paginationOptsValidator,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const isPremium = await hasPremium(ctx, profile);
		const windowStart = isPremium
			? null
			: getFreeTimelineWindowStart(gateNow(args.now));

		const result = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				windowStart === null
					? q.eq("emotionalProfileId", profile._id)
					: q
							.eq("emotionalProfileId", profile._id)
							.gte("createdAt", windowStart)
			)
			.order("desc")
			.paginate(args.paginationOpts);

		const enrichedPage = await Promise.all(
			result.page
				.filter(
					(s): s is Doc<"sessions"> & { mirrorText: string } =>
						s.mirrorText !== null && s.mirrorText !== undefined
				)
				.map(async (session) => {
					const metadata = await ctx.db
						.query("emotional_metadata")
						.withIndex("by_session", (q) => q.eq("sessionId", session._id))
						.unique();

					return {
						_id: session._id,
						confirmationState: session.confirmationState ?? null,
						createdAt: session.createdAt,
						entryType: session.entryType,
						granularLabel: metadata?.granularLabel ?? null,
						hasMirrorAudio:
							session.mirrorAudioStorageId !== null &&
							session.mirrorAudioStorageId !== undefined,
						mirrorText: session.mirrorText,
						pathChosen: session.pathChosen ?? null,
						primaryEmotion: metadata?.primaryEmotion ?? null,
						toneUsed: session.toneUsed ?? null,
					};
				})
		);

		return {
			continueCursor: result.continueCursor,
			isDone: result.isDone,
			page: enrichedPage,
			pageStatus: result.pageStatus,
			splitCursor: result.splitCursor,
		};
	},
	returns: v.object({
		continueCursor: v.string(),
		isDone: v.boolean(),
		page: v.array(
			v.object({
				_id: v.id("sessions"),
				confirmationState: v.union(confirmationStateValidator, v.null()),
				createdAt: v.number(),
				entryType: entryTypeValidator,
				granularLabel: v.union(v.string(), v.null()),
				hasMirrorAudio: v.boolean(),
				mirrorText: v.string(),
				pathChosen: v.union(pathChosenValidator, v.null()),
				primaryEmotion: v.union(v.string(), v.null()),
				toneUsed: v.union(mirrorToneValidator, v.null()),
			})
		),
		pageStatus: v.optional(
			v.union(
				v.literal("SplitRecommended"),
				v.literal("SplitRequired"),
				v.null()
			)
		),
		splitCursor: v.optional(v.union(v.string(), v.null())),
	}),
});

/**
 * Whether the free-tier timeline window is hiding older sessions. Plus users
 * never have anything hidden. Returns windowDays.
 */
export const getTimelineWindowInfo = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const isPremium = await hasPremium(ctx, profile);
		if (isPremium) {
			return {
				hasOlderSessions: false,
				premiumRequired: false,
				windowDays: null,
			};
		}

		const windowStart = getFreeTimelineWindowStart(gateNow(args.now));
		const older = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", profile._id).lt("createdAt", windowStart)
			)
			.first();

		return {
			hasOlderSessions: older !== null,
			premiumRequired: true,
			windowDays: FREE_TIMELINE_WINDOW_DAYS,
		};
	},
	returns: v.object({
		hasOlderSessions: v.boolean(),
		premiumRequired: v.boolean(),
		windowDays: v.union(v.number(), v.null()),
	}),
});

/** Combined session + emotional metadata for the details screen. */
export const getSessionDetails = query({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);

		const metadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();

		return {
			...session,
			granularLabel: metadata?.granularLabel ?? null,
			intensity: metadata?.intensity ?? null,
			primaryEmotion: metadata?.primaryEmotion ?? null,
			thematicTags: metadata?.thematicTags ?? null,
		};
	},
	returns: v.object({
		...sessionDocValidator.fields,
		granularLabel: v.union(v.string(), v.null()),
		intensity: v.union(v.number(), v.null()),
		primaryEmotion: v.union(v.string(), v.null()),
		thematicTags: v.union(v.array(v.string()), v.null()),
	}),
});

export const deliverMirror = internalMutation({
	args: {
		escalationResources: v.optional(v.array(resourceValidator)),
		escalationTriggered: v.optional(v.boolean()),
		gapNamed: v.optional(v.boolean()),
		mirrorModelVersion: v.string(),
		mirrorText: v.string(),
		requiresFollowUp: v.optional(v.boolean()),
		safeguardLevel: v.optional(
			v.union(
				v.literal("none"),
				v.literal("gentle"),
				v.literal("elevated"),
				v.literal("crisis")
			)
		),
		sessionId: v.id("sessions"),
		toneUsed: mirrorToneValidator,
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			throw new Error("Session not found");
		}

		if (session.state !== "processing") {
			return;
		}

		await ctx.db.patch("sessions", args.sessionId, {
			mirrorModelVersion: args.mirrorModelVersion,
			mirrorText: args.mirrorText,
			state: "mirror_delivered",
			toneUsed: args.toneUsed,
			...(args.safeguardLevel ? { safeguardLevel: args.safeguardLevel } : {}),
			...(args.safeguardLevel === "none" && isFlagged(session.safeguardLevel)
				? { flagLoweredAt: Date.now() }
				: {}),
			...(args.escalationTriggered ? { escalationTriggered: true } : {}),
			...(args.escalationResources
				? { escalationResources: args.escalationResources }
				: {}),
			...(args.requiresFollowUp ? { requiresFollowUp: true } : {}),
			...(args.gapNamed ? { gapNamed: true } : {}),
			updatedAt: Date.now(),
		});
		if (
			session.talkMirrorLater &&
			(args.escalationTriggered || session.escalationTriggered)
		) {
			await ctx.db.patch("sessions", args.sessionId, {
				talkMirrorLater: undefined,
			});
		}
		if (
			session.opening?.source === "kept" &&
			isCalm(args.safeguardLevel ?? session.safeguardLevel) &&
			!(args.escalationTriggered || session.escalationTriggered)
		) {
			await captureKeptQuestion(
				ctx,
				"kept_question_answered",
				session.emotionalProfileId,
				{}
			);
		}
	},
});

async function closeIfMirrorLater(ctx: MutationCtx, sessionId: Id<"sessions">) {
	const session = await ctx.db.get("sessions", sessionId);
	if (!session?.talkMirrorLater || session.state !== "mirror_delivered") {
		return;
	}
	if (session.escalationTriggered) {
		await ctx.db.patch("sessions", sessionId, { talkMirrorLater: undefined });
		return;
	}
	const reading = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.unique();
	if (!reading) {
		return;
	}
	await finalizeCompletion(ctx, session, { pathCompleted: false });
}

export const closeMirrorLater = internalMutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		await closeIfMirrorLater(ctx, sessionId);
		return null;
	},
	returns: v.null(),
});

export const getMirrorAudioStorageId = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		return session?.mirrorAudioStorageId ?? null;
	},
});

export const storeMirrorAudio = internalMutation({
	args: {
		sessionId: v.id("sessions"),
		storageId: v.id("_storage"),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return;
		}
		await ctx.db.patch("sessions", args.sessionId, {
			mirrorAudioStorageId: args.storageId,
			updatedAt: Date.now(),
		});
	},
});

export const clearMirrorAudio = internalMutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return;
		}
		await ctx.db.patch("sessions", args.sessionId, {
			mirrorAudioStorageId: undefined,
			updatedAt: Date.now(),
		});
	},
});

/**
 * Returns a signed URL for the session's mirror audio, or null if not yet ready.
 */
export const getMirrorAudioUrl = query({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);
		if (!session.mirrorAudioStorageId) {
			return null;
		}
		return ctx.storage.getUrl(session.mirrorAudioStorageId);
	},
	returns: v.union(v.string(), v.null()),
});

export const failSession = internalMutation({
	args: {
		errorCode: v.optional(sessionErrorCodeValidator),
		errorMessage: v.string(),
		rejected: v.optional(v.boolean()),
		retryAfterMs: v.optional(v.number()),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return;
		}

		if (session.state !== "processing") {
			return;
		}

		await ctx.db.patch("sessions", args.sessionId, {
			errorCode: args.errorCode,
			errorMessage: args.errorMessage,
			state: "error",
			updatedAt: Date.now(),
		});
		if (session.talkMirrorLater) {
			await retryOrDropMirrorLater(ctx, session, args);
		}
	},
});

const MIRROR_LATER_RETRIES = 3;
const MIRROR_LATER_RETRY_MS = 60 * 1000;
const MIRROR_LATER_MAX_WAIT_MS = 10 * 60 * 1000;

async function retryOrDropMirrorLater(
	ctx: MutationCtx,
	session: Doc<"sessions">,
	opts: { rejected?: boolean; retryAfterMs?: number }
) {
	const retries = session.talkMirrorRetries ?? 0;
	if (opts.rejected || retries >= MIRROR_LATER_RETRIES) {
		await ctx.db.patch("sessions", session._id, {
			state: "abandoned",
			updatedAt: Date.now(),
		});
		await finalizeFollowUp(ctx, session, abandonRequiresFollowUp(session));
		return;
	}
	const wait = Math.min(
		opts.retryAfterMs ?? MIRROR_LATER_RETRY_MS * 2 ** retries,
		MIRROR_LATER_MAX_WAIT_MS
	);
	await ctx.db.patch("sessions", session._id, {
		talkMirrorRetries: retries + 1,
	});
	await ctx.scheduler.runAfter(wait, internal.sessions.retryMirrorLater, {
		sessionId: session._id,
	});
}

export const setProcessingStage = internalMutation({
	args: {
		sessionId: v.id("sessions"),
		stage: v.union(v.literal("writing"), v.literal("connecting")),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (session?.state !== "processing") {
			return null;
		}
		await ctx.db.patch("sessions", args.sessionId, {
			processingStage: args.stage,
		});
		return null;
	},
	returns: v.null(),
});

export const writeExerciseSlots = internalMutation({
	args: {
		sessionId: v.id("sessions"),
		slots: v.record(v.string(), v.string()),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return;
		}
		const existing = session.exerciseSlots ?? {};
		await ctx.db.patch("sessions", args.sessionId, {
			exerciseSlots: { ...existing, ...args.slots },
		});
	},
});

export const storeDistilledText = internalMutation({
	args: {
		distilledText: v.string(),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return;
		}

		if (
			session.state === "abandoned" ||
			(session.state === "completed" && !session.talkMirrorLater)
		) {
			return;
		}

		await ctx.db.patch("sessions", args.sessionId, {
			distilledText: args.distilledText,
			updatedAt: Date.now(),
		});
	},
});

export const getSessionKept = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		return session?.kept ?? null;
	},
});

export const checkAbandoned = internalMutation({
	args: {},
	handler: async (ctx) => {
		const cutoff = Date.now() - ABANDON_THRESHOLD_MS;

		const staleStates = [
			"initiated",
			"input_received",
			"processing",
			"mirror_delivered",
			"confirmed",
			"error",
		] as const;

		const stalePathStates = ["path_selected", "path_in_progress"] as const;

		for (const state of [...staleStates, ...stalePathStates]) {
			const staleSessions = await ctx.db
				.query("sessions")
				.withIndex("by_state_and_updatedAt", (q) =>
					q.eq("state", state).lt("updatedAt", cutoff)
				)
				.take(50);

			for (const session of staleSessions) {
				if (session.entryType === "talk" && state === "initiated") {
					await finalizeTalk(ctx, session);
					continue;
				}
				if (
					session.entryType === "talk" &&
					state === "mirror_delivered" &&
					!session.talkMirrorLater &&
					session.updatedAt > Date.now() - TALK_MIRROR_WAIT_MS
				) {
					continue;
				}
				if (
					(stalePathStates as readonly string[]).includes(state) ||
					(session.talkMirrorLater && state === "mirror_delivered")
				) {
					await finalizeCompletion(ctx, session, {
						pathCompleted: false,
						stranded: true,
					});
				} else {
					await ctx.db.patch("sessions", session._id, {
						state: "abandoned",
						updatedAt: Date.now(),
					});
					await finalizeFollowUp(
						ctx,
						session,
						abandonRequiresFollowUp(session)
					);
				}
			}
		}

		const emptyTalks = await ctx.db
			.query("sessions")
			.withIndex("by_entryType_and_state_and_rawInputLength", (q) =>
				q
					.eq("entryType", "talk")
					.eq("state", "abandoned")
					.eq("rawInputLength", undefined)
			)
			.take(50);
		for (const session of emptyTalks) {
			await purgeSessions(ctx, session.emotionalProfileId, [session]);
		}
	},
});
