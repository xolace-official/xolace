/**
 * Readings from what a person already gave us (#488): the session's
 * Understanding, its mood check, and later follow-up answers. Burned and
 * crisis sessions count like any other — burn takes a session off the
 * timeline, not out of the Understanding.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
	type Domain,
	domainOf,
	emotionFamily,
	freeEmotionFamily,
	type PrimaryEmotion,
} from "../lib/understandingVocab";
import type { Reading, UnlockStamp } from "./steadiness";

const VALENCE_FLOOR = 75;
/**
 * Root emotions whose family makes a secondary feeling heavy enough to stand
 * the valence guard down (#532). Children count through `emotionFamily`, and
 * common free-text words through `freeEmotionFamily` (#536).
 * Left out: surprise and confusion (not heavy), joy and love (the guarded side).
 */
const HEAVY_ROOTS = new Set<string>([
	"anger",
	"sadness",
	"grief",
	"fear",
	"anxiety",
	"disgust",
	"shame",
	"guilt",
	"numbness",
] satisfies PrimaryEmotion[]);
const UNCONFIRMED_WEIGHT = 0.5;

/**
 * How much hotter each classifier version scores intensity than the reference
 * (`classifier-v1-haiku-4.5`), as measured by the intensity release gate
 * (`convex/ai/prompts/__evals__/intensity.eval.test.ts`). Subtracted at read
 * time, so stored intensity stays raw and baselines carry across a classifier
 * change instead of resetting. A version ships only with its entry here (0 when
 * the gate finds no shift); unlisted versions (seeds, tests) read as 0.
 */
export const INTENSITY_OFFSET: Record<string, number> = {
	"classifier-v1-haiku-4.5": 0,
	"classifier-v2-haiku-5.5": -0.3, // #537: measured -0.33
};

const MOOD_STEP: Partial<
	Record<NonNullable<Doc<"sessions">["postSessionMood"]>, number>
> = {
	heavier: -15,
	lighter: 15,
	same: 0,
};

const FOLLOW_UP_STEP: Partial<
	Record<NonNullable<Doc<"follow_up_cards">["userResponse"]>, number>
> = {
	heavier: -20,
	lighter: 20,
	processed: 30,
	still_here: 0,
};

/** The fields of one session (and its answered follow-ups) a reading needs. */
export interface SessionEvidence {
	at: number;
	confirmationState?: Doc<"sessions">["confirmationState"];
	followUps: { response: string; at: number }[];
	intensity: number;
	/** INTENSITY_OFFSET for the version that scored `intensity`. */
	intensityOffset?: number;
	postSessionMood?: Doc<"sessions">["postSessionMood"];
	primaryEmotion: string;
	secondaryEmotion?: string;
	thematicTags: string[];
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));

export function readingsFromSession(s: SessionEvidence): Reading[] {
	const domains = new Set(
		s.thematicTags.map(domainOf).filter((d): d is Domain => d !== null)
	);
	if (domains.size === 0) {
		return [];
	}

	const intensity = s.intensity - (s.intensityOffset ?? 0);
	const linear = clamp(100 - ((intensity - 1) * 100) / 9);
	const family = emotionFamily(s.primaryEmotion);
	const heavySecondary =
		s.secondaryEmotion !== undefined &&
		freeEmotionFamily(s.secondaryEmotion).some((e) => HEAVY_ROOTS.has(e));
	// Stands down for heartbreak labelled love, desperate hope (CONTEXT.md → valence guard).
	const guarded =
		(family.includes("joy") || family.includes("love")) && !heavySecondary;
	const value = guarded ? Math.max(linear, VALENCE_FLOOR) : linear;
	// Confirmation says how far to trust the Understanding — and so every
	// reading built on it, self-reports included.
	const weight =
		s.confirmationState === "confirmed" || s.confirmationState === "refined"
			? 1
			: UNCONFIRMED_WEIGHT;

	const points: Pick<Reading, "value" | "at" | "source">[] = [
		{ at: s.at, source: "session", value },
	];
	const mood = s.postSessionMood ? MOOD_STEP[s.postSessionMood] : undefined;
	if (mood !== undefined) {
		points.push({ at: s.at, source: "mood", value: clamp(value + mood) });
	}
	for (const f of s.followUps) {
		const step = (FOLLOW_UP_STEP as Record<string, number | undefined>)[
			f.response
		];
		if (step !== undefined) {
			points.push({
				at: f.at,
				source: "follow_up",
				value: clamp(value + step),
			});
		}
	}

	return [...domains].flatMap((domain) =>
		points.map((p) => ({ ...p, domain, weight }))
	);
}

// ponytail: newest 1000 metadata rows and 1000 cards per read (at most one card
// per session, so the cards cover those sessions). At a 90-day half-life older
// ones barely move the baseline; replace with a stored rollup if a heavy user nears it.
const MAX_SESSIONS = 1000;

/**
 * Every reading that remains for a profile, plus the timezone days are cut in
 * and the domains recorded unlocked — the rest of computeSteadiness's clock.
 */
export async function loadReadings(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<{
	readings: Reading[];
	timezone: string;
	unlocked: UnlockStamp[];
	truncated: boolean;
}> {
	const [metadata, cards, preferences, profile] = await Promise.all([
		ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_createdAt", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.order("desc")
			.take(MAX_SESSIONS),
		ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_created", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.order("desc")
			.take(MAX_SESSIONS),
		ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
			.unique(),
		ctx.db.get("emotional_profiles", profileId),
	]);

	const followUps = new Map<Id<"sessions">, SessionEvidence["followUps"]>();
	for (const card of cards) {
		if (!card.userResponse) {
			continue;
		}
		const answer = {
			at: card.resolvedAt ?? card.createdAt,
			response: card.userResponse,
		};
		followUps.set(card.sessionId, [
			...(followUps.get(card.sessionId) ?? []),
			answer,
		]);
	}

	// One metadata row per session (emotionalMetadata.store upserts).
	const sessions = await Promise.all(
		metadata.map((m) => ctx.db.get("sessions", m.sessionId))
	);
	const readings = metadata.flatMap((meta, i) => {
		const session = sessions[i];
		if (!session) {
			return []; // purged by retention or a wipe
		}
		return readingsFromSession({
			at: session.createdAt,
			confirmationState: session.confirmationState,
			followUps: followUps.get(meta.sessionId) ?? [],
			intensity: meta.intensity,
			intensityOffset: INTENSITY_OFFSET[meta.classifierVersion],
			postSessionMood: session.postSessionMood,
			primaryEmotion: meta.primaryEmotion,
			secondaryEmotion: meta.secondaryEmotion,
			thematicTags: meta.thematicTags,
		});
	});
	return {
		readings,
		timezone: preferences?.notifications.timezone ?? "UTC",
		/** Hit MAX_SESSIONS: older readings exist that this read didn't see. */
		truncated: metadata.length === MAX_SESSIONS,
		unlocked: profile?.unlockedDomains ?? [],
	};
}
