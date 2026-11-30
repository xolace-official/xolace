import type { WidgetTimelineEntry } from "@/lib/widgets/widget-store";
import { localHour, nextLocalMidnight, nextLocalTime } from "./widget-clock";
import {
	payloadFor,
	type Streak,
	streakAtRisk,
	type WidgetSnapshot,
} from "./widget-headline";
import { weekAfterMidnight } from "./widget-week";

/** From this local hour a streak today hasn't kept yet speaks up (#950). */
const EVENING_HOUR = 18;

/**
 * The widget's timeline from `now`: what it shows now, then each moment it
 * must change without the app (iOS draws dated entries on its own; Android
 * uses only the first). Those moments are:
 * - the next two local midnights: at the first today stops counting; at the
 *   second, with no write since, tomorrow didn't count either, so the widget
 *   never ends on a streak or a "today" that's over;
 * - 18:00 local, when a streak today hasn't kept yet speaks up (only when one
 *   is going then, today's or, after the first midnight, tomorrow's);
 * - when a follow-up starts waiting (a pending card once the app would show
 *   it) and when it stops (its workflow or its 3-day wait would expire it),
 *   however far off, so a card never outlives its wait on the widget.
 *
 * `receivedAt` is when the app got the snapshot (a fresh query result, so
 * about when the server worked it out). A Convex query doesn't re-run as the
 * clock moves, so a snapshot can be from before a moment that has since
 * passed: the moments already behind `now` are dropped and the latest of them
 * is what shows now.
 *
 * At each midnight that day stops counting. A streak it didn't keep lapses
 * then, unless a freeze covers the day (`freezeCoversToday`, known only for
 * today: after the second midnight with no write the widget shows days showed
 * up, never a lost streak). Nothing about the streak changes after that.
 *
 * A new headline kind goes in `payloadFor` (`widget-headline.ts`, where the
 * priority order lives), and a new time it flips adds a moment here.
 */
export function widgetTimeline(
	snapshot: WidgetSnapshot,
	now: number,
	receivedAt = now
): WidgetTimelineEntry[] {
	const { timezone } = snapshot.streak;
	const midnight = nextLocalMidnight(receivedAt, timezone);
	const midnights = [midnight, nextLocalMidnight(midnight, timezone)];
	const stateAt = (at: number) => snapshotAt(snapshot, at, midnights);
	const firstEvening = nextLocalTime(receivedAt, timezone, EVENING_HOUR);
	const evenings = [
		firstEvening,
		nextLocalTime(firstEvening, timezone, EVENING_HOUR),
	].filter((at) => streakAtRisk(stateAt(at).streak));
	const times = new Set([receivedAt]);
	const candidates = [
		...midnights,
		...evenings,
		snapshot.followUp?.waitingFrom,
		snapshot.followUp?.waitingUntil,
	];
	for (const at of candidates) {
		if (at !== undefined && at > receivedAt) {
			times.add(at);
		}
	}
	const moments: WidgetTimelineEntry[] = [...times]
		.sort((a, b) => a - b)
		.map((at) => ({
			date: new Date(at),
			payload: payloadFor(stateAt(at), localHour(at, timezone) >= EVENING_HOUR),
		}));
	const passed = moments.filter((moment) => moment.date.getTime() <= now);
	const current = passed.at(-1) ?? moments[0];
	return [
		{ date: new Date(now), payload: current.payload },
		...moments.filter((moment) => moment.date.getTime() > now),
	];
}

/**
 * The snapshot as it stands at `at`: past each midnight (the streak, and the
 * large widget's week moves on a day), or outside a follow-up's wait.
 */
function snapshotAt(
	snapshot: WidgetSnapshot,
	at: number,
	midnights: readonly number[]
): WidgetSnapshot {
	const { followUp } = snapshot;
	const waiting =
		followUp && at >= followUp.waitingFrom && at < followUp.waitingUntil;
	let { streak, week } = snapshot;
	for (const midnight of midnights) {
		if (at >= midnight) {
			streak = afterMidnight(streak);
			week = weekAfterMidnight(week);
		}
	}
	return { ...snapshot, followUp: waiting ? followUp : null, streak, week };
}

/** The new day: nothing counts yet, and the streak stays only if today was kept or frozen. */
function afterMidnight(streak: Streak): Streak {
	const kept = streak.showedUpToday || streak.freezeCoversToday;
	return {
		...streak,
		current: kept ? streak.current : 0,
		// Whether a freeze is left for the new day is the next snapshot's to say.
		freezeCoversToday: false,
		showedUpToday: false,
	};
}
