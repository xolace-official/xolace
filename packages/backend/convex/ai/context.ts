import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { hasPremium } from "../lib/premium";
import { clientNow, queryNowArg } from "../lib/queryClock";
import {
	type MemoryAccess,
	openMemory,
	readUnderstandings,
	recitable,
} from "../memory/gate";
import { streakState } from "../streaks/state";
import { type IntakeSignals, shapeIntakeSignals } from "./intakeSignals";

/** Canonical return type of buildSessionContext. */
export interface SessionContext {
	/** The person's country (`preferences/country.ts`): picks the safeguard's resources. */
	country?: string;
	// ADR-0014: first-session-only intake personalization; null past session one.
	intakeSignals: IntakeSignals | null;
	isFirstSession: boolean;
	// Xolace+ entitlement — the real fence for tone-gated behavior (mirrorTone
	// preference alone isn't trustworthy after a downgrade).
	isPremium: boolean;
	// The memory gate's decision for this reader (#1075): pass it to `recall`.
	memory: MemoryAccess;
	/** The memory profile version in context (#1086), once they have one. */
	memoryProfileVersion: number | null;
	preferences: {
		mirrorTone: string;
		reducedMotion: boolean;
		spaceName?: string;
		voice?: string;
	} | null;
	profile: {
		sessionCount: number;
		currentStreak: number;
		dominantEmotionTags: string[];
		averageSessionDuration?: number;
		onboardingComplete: boolean;
	};
	/** Same-day reach guard: another session by this profile reached today. */
	profileReachedToday: boolean;
	recentMetadata: {
		primaryEmotion: string;
		granularLabel?: string;
		intensity: number;
		thematicTags: string[];
		userLanguageTags: string[];
		temporalContext?: string;
		riskFlag: boolean;
		createdAt: number;
	}[];
	recentSessions: {
		state: string;
		entryType: string;
		timeOfDay?: string;
		pathChosen?: string;
		mirrorText?: string;
		createdAt: number;
	}[];
	// The memory profile, rendered whole, never vector-searched, read through
	// the memory gate. Null until the writer's first version, and with
	// personal memory off.
	semanticProfile: string | null;
	semanticProfileVersion: number | null;
	session: Record<string, unknown>;
	turns: Record<string, unknown>[];
}

/**
 * "YYYY-MM-DD" in the user's own timezone, so "same calendar day" means their
 * day and not UTC's — at UTC+8 a UTC boundary would reset the reach guard at
 * 08:00 local, which is exactly the twice-before-dinner case it exists to stop.
 * Falls back to UTC when no timezone was captured (it is only stored once
 * notifications are configured) or the stored string is unusable.
 */
export function localDay(ms: number, timeZone?: string): string {
	try {
		return new Intl.DateTimeFormat(
			"en-CA",
			timeZone ? { timeZone } : {}
		).format(new Date(ms));
	} catch {
		return new Date(ms).toISOString().slice(0, 10);
	}
}

/** Build the full context needed for AI processing of a session. */
export const buildSessionContext = internalQuery({
	args: {
		// When the caller read the clock: a query can't (lib/queryClock.ts).
		now: queryNowArg,
		// Optional for callers scheduled before the memory gate; the mirror by default.
		reader: v.optional(v.union(v.literal("mirror"), v.literal("clarify"))),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			throw new Error("Session not found");
		}

		// Load profile
		const profile = await ctx.db.get(
			"emotional_profiles",
			session.emotionalProfileId
		);
		if (!profile) {
			throw new Error("Profile not found");
		}

		// Load preferences (for mirrorTone)
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		// Load session turns (refinement history)
		const turns = await ctx.db
			.query("session_turns")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.take(5);

		// Load recent sessions for pattern context (last 10)
		const recentSessions = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.take(10);

		// The memory profile, through the gate (read whole — it carries the
		// longitudinal weight; recent rows below stay as a recency signal).
		const memory = await openMemory(
			ctx,
			profile._id,
			args.reader ?? "mirror",
			clientNow(args.now)
		);

		// How the last sessions felt, without their words unless the gate allows them.
		const recentMetadata = await readUnderstandings(ctx, memory.access, 5);

		// Same-day reach guard (docs/confidence-aware-mirroring.md §3.7): never
		// reach twice in one calendar day per profile. Two rows because the
		// newest may be this session's own reach, which must not suppress its
		// own later turns (those resolve to holding, not plain).
		const reachedSessions = await ctx.db
			.query("sessions")
			.withIndex("by_profile_gapNamed", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("gapNamed", true)
			)
			.order("desc")
			.take(2);
		const today = localDay(
			clientNow(args.now),
			preferences?.notifications.timezone
		);

		// Gated on isFirstSession (ADR-0014): zero added query cost later.
		const isFirstSession = profile.sessionCount === 0;
		const intakeRow = isFirstSession
			? await ctx.db
					.query("intake_responses")
					.withIndex("by_profile", (q) =>
						q.eq("emotionalProfileId", profile._id)
					)
					.unique()
			: null;

		return {
			country: preferences?.country,
			intakeSignals: shapeIntakeSignals(intakeRow),
			isFirstSession,
			isPremium: await hasPremium(ctx, profile),
			memory: memory.access,
			memoryProfileVersion: memory.memoryProfileVersion ?? null,
			preferences: preferences
				? {
						mirrorTone: preferences.mirrorTone,
						reducedMotion: preferences.reducedMotion,
						spaceName: preferences.spaceName,
						voice: preferences.voice,
					}
				: null,
			profile: {
				averageSessionDuration: profile.averageSessionDuration,
				currentStreak: (await streakState(ctx, profile, clientNow(args.now)))
					.streak,
				dominantEmotionTags: profile.dominantEmotionTags,
				onboardingComplete: profile.onboardingComplete,
				sessionCount: profile.sessionCount,
			},
			profileReachedToday: reachedSessions.some(
				(s) =>
					s._id !== args.sessionId &&
					localDay(s.createdAt, preferences?.notifications.timezone) === today
			),
			recentMetadata: recentMetadata.map((m) => ({
				createdAt: m.createdAt,
				granularLabel: m.granularLabel,
				intensity: m.intensity,
				primaryEmotion: m.primaryEmotion,
				riskFlag: m.riskFlag,
				temporalContext: m.temporalContext,
				thematicTags: m.thematicTags,
				userLanguageTags: m.userLanguageTags,
			})),
			recentSessions: recentSessions
				.filter((s) => s._id !== args.sessionId)
				.slice(0, 5)
				.map((s) => ({
					createdAt: s.createdAt,
					entryType: s.entryType,
					// A past mirror holds the user's words back to them: gated like them.
					mirrorText: recitable(memory.access, s) ? s.mirrorText : undefined,
					pathChosen: s.pathChosen,
					state: s.state,
					timeOfDay: s.timeOfDay,
				})),
			semanticProfile: memory.profile,
			semanticProfileVersion: memory.profileVersion,
			session,
			turns,
		};
	},
});
