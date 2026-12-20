import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type Domain, domainOf } from "../lib/understandingVocab";
import { domainValidator } from "../lib/validators";

export const WEEK_MAX_MOMENTS = 300;

/** How a day ended: how its last moment ended, by the after-session check. */
export type DayEnded = "lighter" | "same" | "heavier";

export interface DayDetail {
	/** How the day's last moment ended, or null when it wasn't answered (or "unsure"). */
	ended: DayEnded | null;
	/** Moments that day: one `emotional_metadata` row each (one per session). */
	moments: number;
	/** The life domain the day's moments touched most (a `DOMAINS` key), or null. */
	topDomain: Domain | null;
	/** The day's most frequent primary emotion (the classifier's word), or null. */
	topEmotion: string | null;
}

export const dayDetailValidator = v.object({
	ended: v.union(
		v.literal("lighter"),
		v.literal("same"),
		v.literal("heavier"),
		v.null()
	),
	moments: v.number(),
	topDomain: v.union(domainValidator, v.null()),
	topEmotion: v.union(v.string(), v.null()),
});

type Moment = Pick<
	Doc<"emotional_metadata">,
	"createdAt" | "primaryEmotion" | "sessionId" | "thematicTags"
>;

export function mostFrequent<T>(seen: readonly T[]): T | null {
	const counts = new Map<T, { count: number; last: number }>();
	seen.forEach((value, i) => {
		const acc = counts.get(value) ?? { count: 0, last: i };
		counts.set(value, { count: acc.count + 1, last: i });
	});
	let best: T | null = null;
	let bestCount = 0;
	let bestLast = -1;
	for (const [value, { count, last }] of counts) {
		if (count > bestCount || (count === bestCount && last > bestLast)) {
			best = value;
			bestCount = count;
			bestLast = last;
		}
	}
	return best;
}

export function dayDetail(
	moments: readonly Moment[],
	lastMood: Doc<"sessions">["postSessionMood"] | null
): DayDetail {
	const domains = moments.flatMap((m) => [
		...new Set(
			m.thematicTags.map(domainOf).filter((d): d is Domain => d !== null)
		),
	]);
	const emotions = moments
		.map((m) => m.primaryEmotion.trim())
		.filter((e) => e.length > 0);
	return {
		ended:
			lastMood === undefined || lastMood === null || lastMood === "unsure"
				? null
				: lastMood,
		moments: moments.length,
		topDomain: mostFrequent(domains),
		topEmotion: mostFrequent(emotions),
	};
}
