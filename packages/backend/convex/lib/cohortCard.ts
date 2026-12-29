import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { isUnread, PRIMARY_EMOTIONS } from "./understandingVocab";

export const COHORT_EMOTIONS = PRIMARY_EMOTIONS;

export type CohortEmotion = (typeof COHORT_EMOTIONS)[number];

export function isCohortEmotion(e: string): e is CohortEmotion {
	return (COHORT_EMOTIONS as readonly string[]).includes(e);
}

export const cohortEmotionValidator = v.union(
	...COHORT_EMOTIONS.map((e) => v.literal(e))
);

const COHORT_FLOOR = 3;

type CohortMatchInputs = Pick<
	Doc<"emotional_metadata">,
	"classifierVersion" | "primaryEmotion" | "secondaryEmotion"
>;

export function isCohortMatch(
	s: CohortMatchInputs,
	targetEmotion: CohortEmotion
): boolean {
	return (
		!isUnread(s) &&
		(s.primaryEmotion === targetEmotion || s.secondaryEmotion === targetEmotion)
	);
}

export type CohortCardState =
	| { type: "count"; value: number }
	| { type: "warming" };

export function deriveCohortCardState(count: number): CohortCardState {
	return count >= COHORT_FLOOR
		? { type: "count", value: count }
		: { type: "warming" };
}

const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

export function weekStartUtc(ts: number): number {
	const d = new Date(ts);
	const mondayOffset = (d.getUTCDay() + 6) % 7;
	return (
		Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) -
		mondayOffset * DAY_MS
	);
}
