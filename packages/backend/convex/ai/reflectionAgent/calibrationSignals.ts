import type { Doc } from "../../_generated/dataModel";

const MIN_OUTCOMES = 5;
const MIN_TONE_SAMPLE = 3;
const MIN_LENGTH_SAMPLE = 3;
const MIN_MOOD_SAMPLE = 5;

const HIGH_CONFIRM_RATE = 0.7;
const LOW_CONFIRM_RATE = 0.4;
const SHORTER_LENGTH_RATIO = 0.85;
const LONGER_LENGTH_RATIO = 1.15;
const TONE_GAP = 0.2;
const LIGHTER_MOOD_RATIO = 0.5;
const HEAVIER_MOOD_RATIO = 0.4;

type Outcome = "confirmed" | "refined" | "gave_up";

export interface CalibrationSignals {
	lengthConfirmed: number[];
	lengthMissed: number[];
	mood: { lighter: number; same: number; heavier: number };
	outcomes: Record<Outcome, number>;
	toneOutcomes: Record<string, { confirmed: number; total: number }>;
}

export type SessionSignalRow = Pick<
	Doc<"sessions">,
	"confirmationState" | "toneUsed" | "mirrorText" | "postSessionMood"
>;

export function deriveCalibrationSignals(
	rows: SessionSignalRow[]
): CalibrationSignals {
	const signals: CalibrationSignals = {
		lengthConfirmed: [],
		lengthMissed: [],
		mood: { heavier: 0, lighter: 0, same: 0 },
		outcomes: { confirmed: 0, gave_up: 0, refined: 0 },
		toneOutcomes: {},
	};

	for (const row of rows) {
		const state = row.confirmationState;
		if (state === "confirmed" || state === "refined" || state === "gave_up") {
			signals.outcomes[state] += 1;

			const len = row.mirrorText?.length;
			if (typeof len === "number" && len > 0) {
				if (state === "confirmed") {
					signals.lengthConfirmed.push(len);
				} else {
					signals.lengthMissed.push(len);
				}
			}

			if (row.toneUsed) {
				const bucket = signals.toneOutcomes[row.toneUsed] ?? {
					confirmed: 0,
					total: 0,
				};
				signals.toneOutcomes[row.toneUsed] = bucket;
				bucket.total += 1;
				if (state === "confirmed") {
					bucket.confirmed += 1;
				}
			}
		}

		if (
			row.postSessionMood === "lighter" ||
			row.postSessionMood === "same" ||
			row.postSessionMood === "heavier"
		) {
			signals.mood[row.postSessionMood] += 1;
		}
	}

	return signals;
}

function median(xs: number[]): number {
	const sorted = [...xs].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 0
		? (sorted[mid - 1] + sorted[mid]) / 2
		: sorted[mid];
}

export function computeCalibration(signals: CalibrationSignals): string | null {
	const { confirmed, refined, gave_up } = signals.outcomes;
	const total = confirmed + refined + gave_up;
	if (total < MIN_OUTCOMES) {
		return null;
	}

	const lines: string[] = [];

	const confirmRate = confirmed / total;
	if (confirmRate >= HIGH_CONFIRM_RATE) {
		lines.push(
			"Their first read usually lands. Trust a precise, confident mirror over a hedged one."
		);
	} else if (confirmRate <= LOW_CONFIRM_RATE) {
		lines.push(
			"The first mirror often misses. Leave a little room and let the phrasing invite correction rather than claim certainty."
		);
	}

	if (
		signals.lengthConfirmed.length >= MIN_LENGTH_SAMPLE &&
		signals.lengthMissed.length >= MIN_LENGTH_SAMPLE
	) {
		const landed = median(signals.lengthConfirmed);
		const missed = median(signals.lengthMissed);
		if (landed < missed * SHORTER_LENGTH_RATIO) {
			lines.push("Shorter mirrors land better for them. Keep it tight.");
		} else if (landed > missed * LONGER_LENGTH_RATIO) {
			lines.push(
				"They respond to fuller mirrors with more room, not one-liners."
			);
		}
	}

	const tones = Object.entries(signals.toneOutcomes).filter(
		([, s]) => s.total >= MIN_TONE_SAMPLE
	);
	if (tones.length >= 2) {
		const ranked = tones
			.map(([tone, s]) => ({ rate: s.confirmed / s.total, tone }))
			.sort((a, b) => b.rate - a.rate);
		const [best, next] = ranked;
		if (best.rate - next.rate >= TONE_GAP) {
			lines.push(`The ${best.tone} register tends to land best with them.`);
		}
	}

	const moodTotal =
		signals.mood.lighter + signals.mood.same + signals.mood.heavier;
	if (moodTotal >= MIN_MOOD_SAMPLE) {
		if (signals.mood.lighter / moodTotal >= LIGHTER_MOOD_RATIO) {
			lines.push("Sessions usually leave them lighter.");
		} else if (signals.mood.heavier / moodTotal >= HEAVIER_MOOD_RATIO) {
			lines.push(
				"Sessions don't reliably lift the weight; stay with them rather than trying to resolve it."
			);
		}
	}

	return lines.length > 0 ? lines.join(" ") : null;
}
