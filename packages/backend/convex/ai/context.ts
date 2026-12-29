import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { hasPremium } from "../lib/premium";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { isUnread } from "../lib/understandingVocab";
import {
	type MemoryAccess,
	openMemory,
	readUnderstandings,
	recitable,
} from "../memory/gate";
import { streakState } from "../streaks/state";
import { type IntakeSignals, shapeIntakeSignals } from "./intakeSignals";

export interface SessionContext {
	country?: string;
	intakeSignals: IntakeSignals | null;
	isFirstSession: boolean;
	isPremium: boolean;
	memory: MemoryAccess;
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
	profileReachedToday: boolean;
	recentMetadata: {
		primaryEmotion: string;
		granularLabel?: string;
		intensity: number;
		thematicTags: string[];
		userLanguageTags: string[];
		temporalContext?: string;
		riskFlag: boolean;
		unread: boolean;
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
	semanticProfile: string | null;
	semanticProfileVersion: number | null;
	session: Record<string, unknown>;
	turns: Record<string, unknown>[];
}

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

export const buildSessionContext = internalQuery({
	args: {
		now: queryNowArg,
		reader: v.optional(v.union(v.literal("mirror"), v.literal("clarify"))),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			throw new Error("Session not found");
		}

		const profile = await ctx.db.get(
			"emotional_profiles",
			session.emotionalProfileId
		);
		if (!profile) {
			throw new Error("Profile not found");
		}

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		const turns = await ctx.db
			.query("session_turns")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.take(5);

		const recentSessions = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.take(10);

		const memory = await openMemory(
			ctx,
			profile._id,
			args.reader ?? "mirror",
			clientNow(args.now)
		);

		const recentMetadata = await readUnderstandings(ctx, memory.access, 5);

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
				unread: isUnread(m),
				userLanguageTags: m.userLanguageTags,
			})),
			recentSessions: recentSessions
				.filter((s) => s._id !== args.sessionId)
				.slice(0, 5)
				.map((s) => ({
					createdAt: s.createdAt,
					entryType: s.entryType,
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
