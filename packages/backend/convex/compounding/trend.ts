import type { Domain } from "../lib/understandingVocab";
import {
	computeSteadiness,
	type Reading,
	type SteadinessClock,
} from "./steadiness";

const WEEK_MS = 7 * 86_400_000;
const OVERALL_MIN_DOMAINS = 2;

export function trendFor(
	readings: Reading[],
	{ now, timezone, unlocked }: SteadinessClock
): {
	domains: Map<Domain, number>;
	overall: number | null;
	since: Map<Domain, number>;
	overallSince: number | null;
} {
	const then = now - WEEK_MS;
	const past = new Map(
		computeSteadiness(readings, { now: then, timezone, unlocked })
			.domains.filter((d) => d.state !== "warming")
			.map((d) => [d.domain, d])
	);

	const domains = new Map<Domain, number>();
	const deltas: number[] = [];
	const since = new Map<Domain, number>();
	let readThisWeek = false;
	let anyLiveThen = false;
	for (const d of computeSteadiness(readings, { now, timezone, unlocked })
		.domains) {
		const before = past.get(d.domain);
		if (before === undefined || d.state === "warming") {
			continue;
		}
		const delta = d.raw.steadiness - before.raw.steadiness;
		deltas.push(delta);
		if (d.lastReadingAt > then) {
			readThisWeek = true;
			domains.set(d.domain, Math.round(delta) || 0);
			if (before.quiet) {
				since.set(d.domain, before.lastReadingAt);
			} else {
				anyLiveThen = true;
			}
		}
	}

	const overall =
		readThisWeek && deltas.length >= OVERALL_MIN_DOMAINS
			? Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length) || 0
			: null;
	const overallSince =
		overall !== null && !anyLiveThen ? Math.max(...since.values()) : null;
	return { domains, overall, overallSince, since };
}
