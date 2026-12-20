export type TerminalState = "confirmed" | "refined" | "gave_up" | "abandoned";

export interface ConfirmationSample {
	companion?: string | null;
	state: TerminalState;
	tone?: string | null;
	version: string;
}

export interface VersionStats {
	abandoned: number;
	abandonRate: number;
	confirmed: number;
	firstTryRate: number;
	gaveUp: number;
	judged: number;
	key: string;
	landingRate: number;
	refined: number;
	total: number;
}

export interface ConfirmationSummary {
	byCompanion: VersionStats[];
	byTone: VersionStats[];
	byVersion: VersionStats[];
	overall: VersionStats;
}

export const MIN_JUDGED_FOR_RANKING = 20;

const OVERALL_KEY = "__overall__";

function emptyStats(key: string): VersionStats {
	return {
		abandoned: 0,
		abandonRate: 0,
		confirmed: 0,
		firstTryRate: 0,
		gaveUp: 0,
		judged: 0,
		key,
		landingRate: 0,
		refined: 0,
		total: 0,
	};
}

function tally(stats: VersionStats, state: TerminalState): void {
	stats.total += 1;
	switch (state) {
		case "confirmed":
			stats.confirmed += 1;
			break;
		case "refined":
			stats.refined += 1;
			break;
		case "gave_up":
			stats.gaveUp += 1;
			break;
		case "abandoned":
			stats.abandoned += 1;
			break;
		default: {
			const unexpected: never = state;
			console.warn(
				`[evalMetrics] unknown terminal state: ${String(unexpected)}`
			);
		}
	}
}

function finalize(stats: VersionStats): VersionStats {
	const judged = stats.confirmed + stats.refined + stats.gaveUp;
	stats.judged = judged;
	stats.firstTryRate = judged === 0 ? 0 : stats.confirmed / judged;
	stats.landingRate =
		judged === 0 ? 0 : (stats.confirmed + stats.refined) / judged;
	stats.abandonRate = stats.total === 0 ? 0 : stats.abandoned / stats.total;
	return stats;
}

function groupBy(
	samples: ConfirmationSample[],
	keyOf: (s: ConfirmationSample) => string | null
): VersionStats[] {
	const groups = new Map<string, VersionStats>();
	for (const s of samples) {
		const key = keyOf(s);
		if (key === null) {
			continue;
		}
		let g = groups.get(key);
		if (!g) {
			g = emptyStats(key);
			groups.set(key, g);
		}
		tally(g, s.state);
	}
	return [...groups.values()].map(finalize);
}

export function summarizeConfirmations(
	samples: ConfirmationSample[]
): ConfirmationSummary {
	const overall = emptyStats(OVERALL_KEY);
	for (const s of samples) {
		tally(overall, s.state);
	}
	finalize(overall);

	return {
		byCompanion: groupBy(samples, (s) => s.companion ?? null),
		byTone: groupBy(samples, (s) => s.tone ?? null),
		byVersion: groupBy(samples, (s) => s.version),
		overall,
	};
}

export function rankVersions(
	byVersion: VersionStats[],
	opts: { minJudged?: number } = {}
): { ranked: VersionStats[]; insufficient: VersionStats[] } {
	const minJudged = opts.minJudged ?? MIN_JUDGED_FOR_RANKING;
	const ranked: VersionStats[] = [];
	const insufficient: VersionStats[] = [];

	for (const v of byVersion) {
		(v.judged >= minJudged ? ranked : insufficient).push(v);
	}

	ranked.sort(
		(a, b) =>
			b.landingRate - a.landingRate ||
			b.firstTryRate - a.firstTryRate ||
			b.judged - a.judged
	);
	insufficient.sort((a, b) => b.judged - a.judged);

	return { insufficient, ranked };
}
