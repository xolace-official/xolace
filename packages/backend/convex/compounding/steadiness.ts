import type { Domain } from "../lib/understandingVocab";
import { localDayKey } from "../streaks/activityLog";

const DAY_MS = 86_400_000;
const STEADINESS_HALF_LIFE_DAYS = 21;
export const BASELINE_HALF_LIFE_DAYS = 90;
export const QUIET_AFTER_DAYS = 30;
export const UNLOCK_DAYS = 3;
const SETTLE_DAYS = 5;
const SETTLE_SPAN_DAYS = 21;
export const USUAL_AFTER_MS = SETTLE_SPAN_DAYS * DAY_MS;
const OVERALL_MIN_UNLOCKED = 2;

export interface Reading {
	at: number;
	domain: Domain;
	source: "session" | "mood" | "follow_up";
	value: number;
	weight: number;
}

export type DomainState = "warming" | "unlocked" | "settled";

export interface UnlockStamp {
	at: number;
	domain: Domain;
}

export interface SteadinessClock {
	now: number;
	timezone: string;
	unlocked?: UnlockStamp[];
}

export interface DomainSteadiness {
	baseline: number | null;
	domain: Domain;
	evidenceWeight: number;
	lastReadingAt: number;
	quiet: boolean;
	raw: { steadiness: number; baseline: number };
	readings: Reading[];
	sessionDays: number;
	state: DomainState;
	steadiness: number | null;
}

export function computeSteadiness(
	allReadings: Reading[],
	{ now, timezone, unlocked = [] }: SteadinessClock
): { domains: DomainSteadiness[]; overall: number | null } {
	const byDomain = new Map<Domain, Reading[]>();
	for (const reading of allReadings) {
		if (reading.at > now) {
			continue;
		}
		const list = byDomain.get(reading.domain);
		if (list) {
			list.push(reading);
		} else {
			byDomain.set(reading.domain, [reading]);
		}
	}

	const domains = [...byDomain].map(([domain, readings]) =>
		domainSteadiness(
			domain,
			readings,
			now,
			timezone,
			unlocked.some((u) => u.domain === domain && u.at <= now)
		)
	);
	const shown = domains.filter((d) => d.state !== "warming");
	const recent = shown.filter((d) => !d.quiet);
	const counted = recent.length ? recent : shown;
	const overall =
		shown.length >= OVERALL_MIN_UNLOCKED
			? counted.reduce((sum, d) => sum + d.raw.steadiness, 0) / counted.length
			: null;
	return { domains, overall };
}

function domainSteadiness(
	domain: Domain,
	readings: Reading[],
	now: number,
	timezone: string,
	recordedUnlocked: boolean
): DomainSteadiness {
	const sessions = readings.filter((r) => r.source === "session");
	const sessionDays = new Set(sessions.map((r) => localDayKey(r.at, timezone)))
		.size;
	const firstSessionAt = Math.min(...sessions.map((r) => r.at));
	const lastReadingAt = Math.max(...readings.map((r) => r.at));

	let state: DomainState;
	if (
		sessionDays >= SETTLE_DAYS &&
		now - firstSessionAt >= SETTLE_SPAN_DAYS * DAY_MS
	) {
		state = "settled";
	} else if (sessionDays >= UNLOCK_DAYS || recordedUnlocked) {
		state = "unlocked";
	} else {
		state = "warming";
	}

	const short = decayedMean(readings, now, STEADINESS_HALF_LIFE_DAYS);
	const usual = usualOf(readings, now);
	const usualMean = decayedMean(
		usual.length ? usual : readings,
		now,
		BASELINE_HALF_LIFE_DAYS
	);
	return {
		baseline: state === "settled" ? usualMean.mean : null,
		domain,
		evidenceWeight: short.weight,
		lastReadingAt,
		quiet: now - lastReadingAt >= QUIET_AFTER_DAYS * DAY_MS,
		raw: { baseline: usualMean.mean, steadiness: short.mean },
		readings,
		sessionDays,
		state,
		steadiness: state === "warming" ? null : short.mean,
	};
}

export function usualOf(readings: Reading[], at: number): Reading[] {
	return readings.filter((r) => r.at <= at - USUAL_AFTER_MS);
}

export function decayedMean(
	readings: Reading[],
	now: number,
	halfLifeDays: number
) {
	const newest = Math.max(...readings.map((r) => r.at));
	const halfLife = halfLifeDays * DAY_MS;
	const weights = readings.map(
		(r) => r.weight * 2 ** (-(newest - r.at) / halfLife)
	);
	const weight = weights.reduce((a, b) => a + b, 0);
	const mean =
		readings.reduce((sum, r, i) => sum + weights[i] * r.value, 0) / weight;
	const variance =
		readings.reduce(
			(sum, r, i) => sum + weights[i] * (r.value - mean) ** 2,
			0
		) / weight;
	return {
		mean,
		sd: Math.sqrt(variance),
		weight: weight * 2 ** (-(now - newest) / halfLife),
	};
}
