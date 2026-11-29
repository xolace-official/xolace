import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import {
	WIDGET_PALETTE,
	type WidgetPayload,
	widgetLink,
} from "@/lib/widgets/payload";
import type { WidgetTimelineEntry } from "@/lib/widgets/widget-store";
import { WIDGET_COPY as C } from "./copy";

/** Everything a widget may show for the signed-in user, already filtered by ADR 0005. */
export type WidgetSnapshot = FunctionReturnType<
	typeof api.widgets.snapshot.get
>;

const VENT = widgetLink("voice-vent");
const DAY = 24 * 60 * 60 * 1000;

/**
 * The widget's timeline from `now` through the next 24 hours: what it shows
 * now, then each moment it must change without the app (iOS draws dated
 * entries on its own; Android uses only the first). Those moments are the
 * local midnight, when "showed up today" stops being true, and when a
 * follow-up starts waiting (a pending card once the app would show it).
 *
 * `receivedAt` is when the app got the snapshot (a fresh query result, so
 * about when the server worked it out). A Convex query doesn't re-run as the
 * clock moves, so a snapshot can be from before a moment that has since
 * passed: the moments already behind `now` are dropped and the latest of them
 * is what shows now.
 *
 * At midnight today stops counting. A streak today didn't keep lapses then
 * (unless a freeze covers the day, which the snapshot doesn't carry: the
 * widget shows days showed up until the app next opens, never a lost streak).
 *
 * A new headline kind goes in `payloadFor` (the priority order lives there),
 * and a new time it flips (the 18:00 streak-at-risk check) adds a moment here.
 */
export function widgetTimeline(
	snapshot: WidgetSnapshot,
	now: number,
	receivedAt = now
): WidgetTimelineEntry[] {
	const midnight = nextLocalMidnight(receivedAt, snapshot.streak.timezone);
	const waitingFrom = snapshot.followUp?.waitingFrom;
	const times = [receivedAt, midnight];
	if (
		waitingFrom !== undefined &&
		waitingFrom > receivedAt &&
		waitingFrom <= receivedAt + DAY &&
		waitingFrom !== midnight
	) {
		times.push(waitingFrom);
	}
	const moments: WidgetTimelineEntry[] = times
		.sort((a, b) => a - b)
		.map((at) => ({
			date: new Date(at),
			payload: payloadFor(snapshotAt(snapshot, at, midnight)),
		}));
	const passed = moments.filter((moment) => moment.date.getTime() <= now);
	const current = passed.at(-1) ?? moments[0];
	return [
		{ date: new Date(now), payload: current.payload },
		...moments.filter((moment) => moment.date.getTime() > now),
	];
}

/** The snapshot as it stands at `at`: past midnight, or before a follow-up waits. */
function snapshotAt(
	snapshot: WidgetSnapshot,
	at: number,
	midnight: number
): WidgetSnapshot {
	const { followUp, streak } = snapshot;
	return {
		followUp: followUp && at >= followUp.waitingFrom ? followUp : null,
		streak:
			at >= midnight
				? {
						...streak,
						current: streak.showedUpToday ? streak.current : 0,
						showedUpToday: false,
					}
				: streak,
	};
}

/**
 * What the widget says and offers. The priority order (#950): a waiting
 * follow-up, then a showing-up fact.
 */
function payloadFor(snapshot: WidgetSnapshot): WidgetPayload {
	const { followUp } = snapshot;
	if (followUp) {
		const checkIn = widgetLink("check-in", { cardId: followUp.cardId });
		return {
			actionLabel: C.followUp.action,
			actionUrl: checkIn,
			detail: C.followUp.detail,
			// The card's own words only when the server sent them (ADR 0005).
			headline: followUp.cardText ?? C.followUp.waiting,
			headlineShort: C.followUp.waiting,
			kind: "follow-up",
			palette: WIDGET_PALETTE,
			url: checkIn,
		};
	}
	return {
		...factHeadline(snapshot),
		actionLabel: C.vent,
		actionUrl: VENT,
		kind: "fact",
		palette: WIDGET_PALETTE,
		url: VENT,
	};
}

type Headline = Pick<WidgetPayload, "headline" | "headlineShort" | "detail">;

/** With nothing waiting, a showing-up fact. */
function factHeadline({ streak }: WidgetSnapshot): Headline {
	const detail = streak.showedUpToday ? C.detail.showedUp : C.detail.open;
	if (streak.current > 0) {
		const day = C.streak(streak.current);
		return { detail, headline: day, headlineShort: day };
	}
	if (streak.daysShowedUp > 0) {
		return {
			detail,
			headline: C.daysShowedUp(streak.daysShowedUp),
			headlineShort: C.daysShowedUpShort(streak.daysShowedUp),
		};
	}
	return {
		detail,
		headline: C.firstDay.headline,
		headlineShort: C.firstDay.short,
	};
}

type WallClock = {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
};

function wallClock(at: number, timeZone: string): WallClock {
	const parts = new Intl.DateTimeFormat("en-US", {
		day: "numeric",
		hour: "numeric",
		hourCycle: "h23",
		minute: "numeric",
		month: "numeric",
		second: "numeric",
		timeZone,
		year: "numeric",
	}).formatToParts(new Date(at));
	const field = (type: keyof WallClock) =>
		Number(parts.find((part) => part.type === type)?.value);
	return {
		day: field("day"),
		hour: field("hour"),
		minute: field("minute"),
		month: field("month"),
		second: field("second"),
		year: field("year"),
	};
}

/** How far the zone's wall clock is ahead of UTC at `at`, in ms. */
function offsetAt(at: number, timeZone: string): number {
	const w = wallClock(at, timeZone);
	const wallAsUtc = Date.UTC(
		w.year,
		w.month - 1,
		w.day,
		w.hour,
		w.minute,
		w.second
	);
	return wallAsUtc - (at - (at % 1000));
}

function knownZone(timeZone: string): string {
	try {
		return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions()
			.timeZone;
	} catch {
		return "UTC";
	}
}

/**
 * The next local midnight after `now` in an IANA timezone, as an epoch ms.
 * Correct across DST changes; an unknown zone counts as UTC, as on the server.
 */
export function nextLocalMidnight(now: number, timezone: string): number {
	const zone = knownZone(timezone);
	const today = wallClock(now, zone);
	const midnightAsUtc = Date.UTC(today.year, today.month - 1, today.day + 1);
	// The offset can differ at midnight (a DST change today): settle on it.
	const guess = midnightAsUtc - offsetAt(now, zone);
	return midnightAsUtc - offsetAt(guess, zone);
}
