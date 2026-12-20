import type { Domain } from "../lib/understandingVocab";
import { localDayKey } from "../streaks/activityLog";
import {
	BASELINE_HALF_LIFE_DAYS,
	type DomainSteadiness,
	decayedMean,
	QUIET_AFTER_DAYS,
	type Reading,
	USUAL_AFTER_MS,
	usualOf,
} from "./steadiness";

const DAY_MS = 86_400_000;
const MIN_BAND = 10;
const SIGNAL_WINDOW_MS = USUAL_AFTER_MS;
const MIN_BELOW_DAYS = 2;
const ANCHOR_CAP_MS = 90 * DAY_MS;
const SILENCE_MS = QUIET_AFTER_DAYS * DAY_MS;
const SHARE_LONG_MS = 90 * DAY_MS;

interface Clock {
	now: number;
	timezone: string;
}
export interface OpenStretch {
	anchorBaseline: number;
	startedAt: number;
}
export type Judged =
	| {
			state: "compounding" | "easing";
			gap: number;
			band: number;
			baseline: number;
	  }
	| { ended: "quiet" | "usual"; endedAt: number };

export function bandOf(d: DomainSteadiness, since: number): number {
	const usual = usualOf(d.readings, since);
	if (usual.length === 0) {
		return MIN_BAND;
	}
	return Math.max(
		MIN_BAND,
		decayedMean(usual, since, BASELINE_HALF_LIFE_DAYS).sd
	);
}

export function opens(d: DomainSteadiness, { now, timezone }: Clock): boolean {
	if (d.state !== "settled") {
		return false;
	}
	const { baseline } = d.raw;
	if (baseline - d.raw.steadiness <= bandOf(d, now)) {
		return false;
	}
	const belowDays = new Set(
		d.readings
			.filter(
				(r) =>
					r.source === "session" &&
					r.at > now - SIGNAL_WINDOW_MS &&
					r.value < baseline
			)
			.map((r) => localDayKey(r.at, timezone))
	);
	return belowDays.size >= MIN_BELOW_DAYS;
}

export function judgeOpen(
	d: DomainSteadiness,
	row: OpenStretch,
	clock: Clock
): Judged {
	const quietAt = lapsedAt(d.readings, row.startedAt, clock.now);
	if (quietAt !== null) {
		return { ended: "quiet", endedAt: quietAt };
	}

	const baseline =
		clock.now - row.startedAt < ANCHOR_CAP_MS
			? row.anchorBaseline
			: d.raw.baseline;
	const band = bandOf(d, row.startedAt);
	const gap = baseline - d.raw.steadiness;
	if (gap < band / 2) {
		return { ended: "usual", endedAt: clock.now };
	}
	return {
		band,
		baseline,
		gap,
		state: isEasing(d, clock.timezone) ? "easing" : "compounding",
	};
}

function lapsedAt(
	readings: Reading[],
	startedAt: number,
	now: number
): number | null {
	let last = Math.max(
		0,
		...readings.map((r) => r.at).filter((at) => at <= startedAt)
	);
	for (const at of readings
		.map((r) => r.at)
		.filter((t) => t > startedAt)
		.sort((a, b) => a - b)) {
		if (at - last >= SILENCE_MS) {
			break;
		}
		last = at;
	}
	const next = readings.find((r) => r.at > last);
	return next || now - last >= SILENCE_MS ? last + SILENCE_MS : null;
}

export function isEasing(d: DomainSteadiness, timezone: string): boolean {
	const latest = new Map<string, Reading>();
	for (const r of d.readings) {
		const day = localDayKey(r.at, timezone);
		const seen = latest.get(day);
		if (!seen || r.at >= seen.at) {
			latest.set(day, r);
		}
	}
	const lastTwo = [...latest.values()].sort((a, b) => b.at - a.at).slice(0, 2);
	return (
		lastTwo.length === 2 && lastTwo.every((r) => r.value > d.raw.steadiness)
	);
}

function sessionsSince(readings: Reading[], since: number, now: number) {
	const sessions = new Map<number, Set<Domain>>();
	for (const r of readings) {
		if (r.source !== "session" || r.at <= since || r.at > now) {
			continue;
		}
		sessions.set(r.at, (sessions.get(r.at) ?? new Set()).add(r.domain));
	}
	return [...sessions.values()];
}

export function shareTrend(
	readings: Reading[],
	domain: Domain,
	now: number
): number {
	const share = (ms: number) => {
		const sessions = sessionsSince(readings, now - ms, now);
		return sessions.length
			? sessions.filter((s) => s.has(domain)).length / sessions.length
			: 0;
	};
	return share(SIGNAL_WINDOW_MS) - share(SHARE_LONG_MS);
}

export function sharedSessions(
	readings: Reading[],
	a: Domain,
	b: Domain,
	now: number
): number {
	return sessionsSince(readings, now - SIGNAL_WINDOW_MS, now).filter(
		(s) => s.has(a) && s.has(b)
	).length;
}
