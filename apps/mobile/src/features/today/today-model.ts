import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { type DayPhase, NOON } from "@/lib/day-phase";
import type { ProfileSummary } from "@/lib/profile-summary";
import { COPY } from "./copy";
import { type KindlingEmptyMode, kindlingCardMode } from "./kindling/card-mode";
import type { KindlingView } from "./kindling/kindling-model";
import type { RailTile } from "./rail/rail-model";

export type TodayPhase = DayPhase;

export type CardMode =
	| "loading"
	| "idle"
	| "waiting"
	| "ready"
	| "next"
	| "failed";

export function cardMode(state: string | null | undefined): CardMode {
	switch (state) {
		case undefined:
			return "loading";
		case "input_received":
		case "processing":
			return "waiting";
		case "mirror_delivered":
			return "ready";
		case "confirmed":
			return "next";
		case "error":
			return "failed";
		default:
			return "idle";
	}
}

export function cardFace(mode: CardMode) {
	return mode === "idle" || mode === "loading" ? null : COPY.card[mode];
}

/**
 * The words on the Reflect card. A question they carried over from the month is
 * drawn as its own. A draft comes before it, since a tap opens the draft.
 */
export function cardWords({
	draftWaiting,
	mode,
	monthPrompt,
	phase,
}: {
	draftWaiting: boolean;
	mode: CardMode;
	monthPrompt: string | null;
	phase: TodayPhase;
}): { monthPrompt: string | null; prompt: string } {
	const face = cardFace(mode);
	if (draftWaiting && !face) {
		return { monthPrompt: null, prompt: COPY.card.draft };
	}
	return {
		monthPrompt: face ? null : monthPrompt,
		prompt: face?.title ?? COPY.card.prompt[phase],
	};
}

export function cardA11yHint(mode: CardMode, doorsHint: string): string {
	const face = cardFace(mode);
	if (face) {
		return `${COPY.opensReflect}. ${face.body}`;
	}
	return mode === "idle" ? doorsHint : COPY.opensReflect;
}

/** The header's words: the phase, with the day phase's morning split off at noon. */
export type HeaderPart = Exclude<TodayPhase, "day"> | "morning" | "afternoon";

function headerPart(phase: TodayPhase, hour: number): HeaderPart {
	if (phase !== "day") {
		return phase;
	}
	return hour < NOON ? "morning" : "afternoon";
}

export function headerCopy(
	phase: TodayPhase,
	hour: number,
	weekday: string,
	name: string | null | undefined
): { eyebrow: string; greeting: string } {
	const part = headerPart(phase, hour);
	const trimmed = name?.trim();
	return {
		eyebrow: `${weekday} · ${COPY.partOfDay[part]}`,
		greeting: COPY.greeting[part](trimmed ? trimmed : null),
	};
}

export type Door = "talk" | "vent" | "sit";

export function monthPromptOnCard(
	carried: { prompt: string; carryUntil: number } | null | undefined,
	now: number
): string | null {
	if (!carried || carried.carryUntil <= now) {
		return null;
	}
	const prompt = carried.prompt.trim();
	return prompt ? prompt : null;
}

export interface TodayFold {
	campfireSettled: boolean;
	kindling: KindlingView | null | undefined;
	kindlingEmpty: KindlingEmptyMode | undefined;
	phase: TodayPhase;
	rail: RailTile[] | undefined;
	session:
		| Pick<
				NonNullable<FunctionReturnType<typeof api.sessions.getActive>>,
				"state"
		  >
		| null
		| undefined;
	summary: Pick<ProfileSummary, "displayName" | "currentStreak"> | undefined;
	xolacersSettled: boolean;
}

export function todayReady(fold: TodayFold): boolean {
	if (fold.summary === undefined || fold.session === undefined) {
		return false;
	}
	if (fold.phase === "late") {
		return fold.rail !== undefined;
	}
	return (
		kindlingCardMode(fold.kindling, fold.kindlingEmpty) !== undefined &&
		fold.campfireSettled &&
		fold.xolacersSettled
	);
}

export const TODAY_HOLD_MS = 2500;

export function todayHolds(hold: {
	ready: boolean;
	offline: boolean;
	waitedMs: number;
}): boolean {
	return !(hold.ready || hold.offline) && hold.waitedMs < TODAY_HOLD_MS;
}

export function campfireSettled(
	cohortStatus: string | undefined,
	v2Intake: boolean | undefined,
	statsSettled: boolean
): boolean {
	if (cohortStatus === undefined) {
		return false;
	}
	if (cohortStatus !== "hidden") {
		return true;
	}
	return v2Intake !== undefined && (!v2Intake || statsSettled);
}

export const introDue = (playedDay: string | null, today: string): boolean =>
	playedDay !== today;

export interface SeenStreak {
	count: number;
	ignitedDay: string | null;
}

function streakStep(
	seen: SeenStreak | null,
	count: number,
	today: string
): { ignite: boolean; next: SeenStreak } {
	if (!seen) {
		return { ignite: false, next: { count, ignitedDay: null } };
	}
	const ignite = count > seen.count && seen.ignitedDay !== today;
	return {
		ignite,
		next: { count, ignitedDay: ignite ? today : seen.ignitedDay },
	};
}

export interface StreakShown {
	count: number;
	day: string;
	igniteKey: number;
}

export function nextStreakShown(
	shown: StreakShown | null,
	count: number | undefined,
	day: string,
	seen: () => SeenStreak | null
): { shown: StreakShown; keep: SeenStreak } | null {
	if (count === undefined || (shown?.count === count && shown.day === day)) {
		return null;
	}
	const { ignite, next } = streakStep(seen(), count, day);
	return {
		keep: next,
		shown: {
			count,
			day,
			igniteKey: (shown?.igniteKey ?? 0) + (ignite ? 1 : 0),
		},
	};
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null;

const parse = (raw: string | null): unknown => {
	if (!raw) {
		return null;
	}
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
};

export function parseSeenStreak(
	raw: string | null,
	userId: string
): SeenStreak | null {
	const v = parse(raw);
	if (
		!isRecord(v) ||
		v.userId !== userId ||
		typeof v.count !== "number" ||
		!(v.ignitedDay === null || typeof v.ignitedDay === "string")
	) {
		return null;
	}
	return { count: v.count, ignitedDay: v.ignitedDay };
}

export function parseIntroDay(
	raw: string | null,
	userId: string
): string | null {
	const v = parse(raw);
	return isRecord(v) && v.userId === userId && typeof v.day === "string"
		? v.day
		: null;
}

export function localDay(now: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
