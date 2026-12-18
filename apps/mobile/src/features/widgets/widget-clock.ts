/**
 * The user's wall clock, for the widget's dated timeline: when a local hour
 * next comes round, as an instant, correct across DST changes. An unknown
 * timezone counts as UTC, as on the server.
 */

interface WallClock {
	day: number;
	hour: number;
	minute: number;
	month: number;
	second: number;
	year: number;
}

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
	return wallAsUtc(at, timeZone) - (at - (at % 1000));
}

function knownZone(timeZone: string): string {
	try {
		return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions()
			.timeZone;
	} catch {
		return "UTC";
	}
}

/** The hour (0–23) on the user's wall clock at `at`. */
export function localHour(at: number, timezone: string): number {
	return wallClock(at, knownZone(timezone)).hour;
}

/** A wall-clock time in the zone, as if it were UTC (what `Date.UTC` gives). */
function wallAsUtc(at: number, timeZone: string): number {
	const w = wallClock(at, timeZone);
	return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
}

/**
 * The instant the zone's wall clock reads `wall` (a `Date.UTC` of the wall
 * time), judged from the offset at `near`. Across a DST change the offset
 * differs by then, so settle on the offset at the first guess. A repeated
 * wall time (clocks going back) is its first reading; one the clocks skip (a
 * jump at midnight, as in Chile or Cuba) is the jump itself, when the day
 * actually starts.
 */
function instantOf(wall: number, near: number, zone: string): number {
	const first = wall - offsetAt(near, zone);
	const second = wall - offsetAt(first, zone);
	const reading = [first, second]
		.filter((at) => wallAsUtc(at, zone) === wall)
		.sort((a, b) => a - b);
	return reading[0] ?? Math.max(first, second);
}

/** The first instant after `now` when the user's wall clock reads `hour`:00. */
export function nextLocalTime(
	now: number,
	timezone: string,
	hour: number
): number {
	const zone = knownZone(timezone);
	const today = wallClock(now, zone);
	let at = now;
	for (const days of [0, 1]) {
		const wall = Date.UTC(today.year, today.month - 1, today.day + days, hour);
		at = instantOf(wall, now, zone);
		if (at > now) {
			break;
		}
	}
	return at;
}

/** The next local midnight after `now`, as an epoch ms. */
export function nextLocalMidnight(now: number, timezone: string): number {
	return nextLocalTime(now, timezone, 0);
}
