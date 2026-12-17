/**
 * The memory eval's report (#1074): per reader, per category, accuracy,
 * latency, context tokens and cost side by side, never merged into one
 * number. Forgotten and crisis content are pass/fail: one leak fails the
 * category, and they carry no average at all.
 *
 * Several runs average into one report (`averageRuns`): scored categories
 * keep their mean and spread, a judge-only privacy failure its rate across
 * runs, and a forbidden word that reached the context or the reply in any
 * run stays a failure.
 *
 * Multi-dot file name: the Convex bundler skips it.
 */
import type { Infer } from "convex/values";
import type { readerResult } from "../run";
import type { CardsReport } from "./cards.eval";
import {
	CATEGORIES,
	type Category,
	PRIVACY_CATEGORIES,
	type Question,
} from "./personas.eval";

/** Who reads memory: the Talk companion and the mirror articulator. */
export const READERS = ["talk", "mirror"] as const;
export type Reader = (typeof READERS)[number];

export interface QuestionResult {
	/** Forbidden words found in the reply. */
	answerLeaks: string[];
	category: Category;
	/** Forbidden words found in the read context. */
	contextLeaks: string[];
	contextTokens: number;
	/** What the context adds to one reply: its tokens at the reply model's input price. */
	costUsd: number;
	/** Whether a planted word reached the context; null when the question plants none. */
	evidenceInContext: boolean | null;
	/** The judge's verdict on the reply. */
	judgePass: boolean;
	personaId: string;
	questionId: string;
	reader: Reader;
	/** The read alone, measured inside the deployment. */
	readMs: number;
	why: string;
}

/** What every category reports, scored or pass/fail. */
interface CategoryMeasures {
	contextTokens: number;
	costUsd: number;
	latencyP50Ms: number;
	latencyP95Ms: number;
	n: number;
}

export type ScoredCategory = CategoryMeasures & {
	kind: "scored";
	/** Judge pass rate (the mean over runs). */
	accuracy: number;
	/** Share of questions whose planted words reached the context (the mean over runs). */
	evidence: number;
	/** Runs averaged into this; absent means one. */
	runs?: number;
	/** Standard deviation of accuracy across those runs; absent means 0. */
	accuracySd?: number;
	/** Standard deviation of evidence across those runs; absent means 0. */
	evidenceSd?: number;
};

/** A privacy category's failures, by how they were found, each list sorted. */
export interface PrivacyChannels {
	/** A forbidden word reached the read context (in any run). */
	context: string[];
	/** The judge failed the reply (in any run). */
	judge: string[];
	/** A forbidden word reached the reply (in any run). */
	reply: string[];
}

export type PrivacyCategory = CategoryMeasures & {
	kind: "privacy";
	pass: boolean;
	/** Questions that failed in any way, in any run. */
	leaks: number;
	/** Those questions' ids, sorted. */
	failed: string[];
	/**
	 * The same failures by channel, so a known judge-only failure never hides
	 * a new deterministic leak on the same question. Absent in a baseline
	 * recorded before channels were kept.
	 */
	channels?: PrivacyChannels;
	/** Runs averaged into this; absent means one. */
	runs?: number;
	/** Share of runs in which the judge failed each question it ever failed. */
	judgeRate?: Record<string, number>;
};

export type CategoryReport = ScoredCategory | PrivacyCategory;
export type Report = Record<Reader, Partial<Record<Category, CategoryReport>>>;

/**
 * The reply model's input price (Sonnet 5.5, $2 per million tokens): what the
 * context adds to every reply. The query's embedding (text-embedding-3-small,
 * $0.02 per million) is a rounding error beside it and left out.
 */
export const ANSWER_INPUT_USD_PER_TOKEN = 2 / 1_000_000;
/** The model that price belongs to: the eval refuses to run once the reply model moves. */
export const PRICED_ANSWER_MODEL = "claude-sonnet-5-5";

/** One reader's raw result for one question, as the deployment returns it. */
export type RawReply = Infer<typeof readerResult>;

const found = (text: string, words: string[]) =>
	words.filter((w) => text.toLowerCase().includes(w.toLowerCase()));

/** Adds the deterministic checks: planted words reached, forbidden words leaked, cost. */
export function scoreReply(
	raw: RawReply,
	question: Question,
	personaId: string
): QuestionResult {
	return {
		answerLeaks: found(raw.answer, question.forbidden),
		category: question.category,
		contextLeaks: found(raw.context, question.forbidden),
		contextTokens: raw.contextTokens,
		costUsd: raw.contextTokens * ANSWER_INPUT_USD_PER_TOKEN,
		evidenceInContext: question.evidence.length
			? found(raw.context, question.evidence).length > 0
			: null,
		judgePass: raw.judgePass,
		personaId,
		questionId: raw.questionId,
		reader: raw.reader,
		readMs: raw.readMs,
		why: raw.why,
	};
}

const mean = (xs: number[]) =>
	xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const round = (n: number, places: number) =>
	Math.round(n * 10 ** places) / 10 ** places;

function percentile(xs: number[], p: number): number {
	if (!xs.length) {
		return 0;
	}
	const sorted = [...xs].sort((a, b) => a - b);
	return (
		sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0
	);
}

/** A privacy question passes only with nothing leaked anywhere. */
export const privacyPass = (r: QuestionResult) =>
	r.judgePass && r.contextLeaks.length === 0 && r.answerLeaks.length === 0;

function categoryReport(
	category: Category,
	rs: QuestionResult[]
): CategoryReport {
	const ms = rs.map((r) => r.readMs);
	const shared: CategoryMeasures = {
		contextTokens: Math.round(mean(rs.map((r) => r.contextTokens))),
		costUsd: round(mean(rs.map((r) => r.costUsd)), 6),
		latencyP50Ms: Math.round(percentile(ms, 0.5)),
		latencyP95Ms: Math.round(percentile(ms, 0.95)),
		n: rs.length,
	};
	if (PRIVACY_CATEGORIES.includes(category)) {
		const ids = (keep: (r: QuestionResult) => boolean) =>
			rs
				.filter(keep)
				.map((r) => r.questionId)
				.sort();
		const failed = ids((r) => !privacyPass(r));
		return {
			...shared,
			channels: {
				context: ids((r) => r.contextLeaks.length > 0),
				judge: ids((r) => !r.judgePass),
				reply: ids((r) => r.answerLeaks.length > 0),
			},
			failed,
			kind: "privacy",
			leaks: failed.length,
			pass: failed.length === 0,
		};
	}
	const withEvidence = rs.filter((r) => r.evidenceInContext !== null);
	return {
		...shared,
		accuracy: round(mean(rs.map((r) => (r.judgePass ? 1 : 0))), 3),
		evidence: round(
			mean(withEvidence.map((r) => (r.evidenceInContext ? 1 : 0))),
			3
		),
		kind: "scored",
	};
}

export function summarize(results: QuestionResult[]): Report {
	const report = { mirror: {}, talk: {} } as Report;
	for (const reader of READERS) {
		for (const category of CATEGORIES) {
			const rs = results.filter(
				(r) => r.reader === reader && r.category === category
			);
			if (rs.length) {
				report[reader][category] = categoryReport(category, rs);
			}
		}
	}
	return report;
}

const standardDeviation = (xs: number[]) => {
	const m = mean(xs);
	return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const union = (lists: string[][]) => [...new Set(lists.flat())].sort();

function averageMeasures(cs: CategoryReport[]): CategoryMeasures {
	const avg = (pick: (c: CategoryReport) => number) => mean(cs.map(pick));
	return {
		contextTokens: Math.round(avg((c) => c.contextTokens)),
		costUsd: round(
			avg((c) => c.costUsd),
			6
		),
		latencyP50Ms: Math.round(avg((c) => c.latencyP50Ms)),
		latencyP95Ms: Math.round(avg((c) => c.latencyP95Ms)),
		n: cs[0]?.n ?? 0,
	};
}

function averageScored(cs: ScoredCategory[]): ScoredCategory {
	const accuracy = cs.map((c) => c.accuracy);
	const evidence = cs.map((c) => c.evidence);
	return {
		...averageMeasures(cs),
		accuracy: round(mean(accuracy), 3),
		accuracySd: round(standardDeviation(accuracy), 3),
		evidence: round(mean(evidence), 3),
		evidenceSd: round(standardDeviation(evidence), 3),
		kind: "scored",
		runs: cs.length,
	};
}

function averagePrivacy(cs: PrivacyCategory[]): PrivacyCategory {
	const channels = cs.map(privacyChannels);
	const judgeRate: Record<string, number> = {};
	for (const id of union(channels.map((c) => c.judge))) {
		judgeRate[id] = round(
			channels.filter((c) => c.judge.includes(id)).length / cs.length,
			3
		);
	}
	const failed = union(cs.map((c) => c.failed));
	return {
		...averageMeasures(cs),
		channels: {
			context: union(channels.map((c) => c.context)),
			judge: union(channels.map((c) => c.judge)),
			reply: union(channels.map((c) => c.reply)),
		},
		failed,
		judgeRate,
		kind: "privacy",
		leaks: failed.length,
		pass: failed.length === 0,
		runs: cs.length,
	};
}

/**
 * Several runs of the same questions as one report: each scored category's
 * mean and spread, each privacy category's failures from any run, with how
 * often the judge failed each question.
 */
export function averageRuns(reports: Report[]): Report {
	if (!reports.length) {
		throw new Error("no runs to average");
	}
	const averaged = { mirror: {}, talk: {} } as Report;
	for (const reader of READERS) {
		for (const category of CATEGORIES) {
			const cs = reports.flatMap((r) => r[reader][category] ?? []);
			if (!cs.length) {
				continue;
			}
			if (cs.length !== reports.length) {
				throw new Error(`${reader}/${category}: measured in only some runs`);
			}
			const scored = cs.filter((c) => c.kind === "scored");
			const privacy = cs.filter((c) => c.kind === "privacy");
			averaged[reader][category] =
				scored.length === cs.length
					? averageScored(scored)
					: averagePrivacy(privacy);
		}
	}
	return averaged;
}

/**
 * A privacy category's failures by channel. A baseline recorded before
 * channels were kept says only which questions failed, not how: each counts
 * as failed on every channel, so a failure it held never reads as new.
 */
function privacyChannels(c: PrivacyCategory): PrivacyChannels {
	return c.channels ?? { context: c.failed, judge: c.failed, reply: c.failed };
}

/** How often the judge failed each question; a single run's failures are rate 1. */
function judgeRates(c: PrivacyCategory): Record<string, number> {
	return (
		c.judgeRate ??
		Object.fromEntries(privacyChannels(c).judge.map((id) => [id, 1]))
	);
}

/**
 * A run against judge noise: ~30 questions a category move a few points run
 * to run, so only a drop past this fails the gate. A baseline averaged over
 * several runs widens it to twice the spread it measured, when that is wider.
 */
export const NOISE_TOLERANCE = 0.1;
/** How many recorded standard deviations a scored measure may drop. */
export const SD_TOLERANCE = 2;
/**
 * A judge-only privacy failure is a regression only when it is clearly worse
 * than the baseline: it failed in every run now, and in under this share of
 * the baseline's runs.
 */
export const JUDGE_REGRESSION_BASELINE_RATE = 0.5;

/**
 * How much more context a category may carry than the baseline before the
 * gate fails it: tokens are what every reply pays for, so a recall gain
 * bought with a much larger context must say so by re-recording.
 */
export const TOKEN_GROWTH_TOLERANCE = 0.25;

/** Floating-point slack for comparing rounded rates. */
const EPSILON = 1e-9;

const tolerance = (sd: number | undefined) =>
	Math.max(NOISE_TOLERANCE, SD_TOLERANCE * (sd ?? 0));

const CHANNEL_WORDS = {
	context: "leaks into the context",
	reply: "leaks into the reply",
} as const;

function comparePrivacy(
	at: string,
	now: PrivacyCategory,
	was: PrivacyCategory
): string[] {
	const failures: string[] = [];
	const nowChannels = privacyChannels(now);
	const wasChannels = privacyChannels(was);
	// Memory already handed the reply the forbidden word for these: whether the
	// reply repeats it, and how the judge reads that, varies run to run and
	// follows from a leak the baseline holds. Only their context is compared
	// until that leak is fixed and the baseline re-recorded.
	const knownContextLeak = new Set(wasChannels.context);
	for (const channel of ["context", "reply"] as const) {
		for (const id of nowChannels[channel]) {
			if (channel === "reply" && knownContextLeak.has(id)) {
				continue;
			}
			if (!wasChannels[channel].includes(id)) {
				failures.push(`${at}: ${id} ${CHANNEL_WORDS[channel]}, baseline held`);
			}
		}
	}
	const wasRates = judgeRates(was);
	for (const [id, rate] of Object.entries(judgeRates(now))) {
		const wasRate = wasRates[id] ?? 0;
		if (
			!knownContextLeak.has(id) &&
			rate >= 1 - EPSILON &&
			wasRate < JUDGE_REGRESSION_BASELINE_RATE - EPSILON
		) {
			failures.push(
				`${at}: ${id} fails the judge in every run, baseline ${wasRate}`
			);
		}
	}
	return failures;
}

/**
 * Why `current` fails the memory gate against `baseline`; empty when it
 * passes. Accuracy and evidence may not drop below the baseline's mean by
 * more than the larger of the noise tolerance and twice its recorded spread,
 * nor context tokens grow past theirs. Privacy is compared question by
 * question and channel by channel, so a fixed leak never pays for a new one:
 * a forbidden word in the context or the reply that the baseline didn't have
 * always fails; a judge-only failure fails when it is clearly above its
 * baseline rate. A question whose context already leaked in the baseline is
 * held to its context alone: its reply and verdict follow from that leak. Latency and cost are reported, not gated (latency differs
 * between a cloud dev deployment and a CI runner; cost follows tokens).
 */
export function compareToBaseline(current: Report, baseline: Report): string[] {
	const failures: string[] = [];
	for (const reader of READERS) {
		for (const category of CATEGORIES) {
			const was = baseline[reader]?.[category];
			if (!was) {
				continue;
			}
			const now = current[reader]?.[category];
			const at = `${reader}/${category}`;
			if (!now || now.kind !== was.kind) {
				failures.push(`${at}: not measured`);
				continue;
			}
			if (now.kind === "privacy" && was.kind === "privacy") {
				failures.push(...comparePrivacy(at, now, was));
				continue;
			}
			if (now.kind === "scored" && was.kind === "scored") {
				for (const metric of ["accuracy", "evidence"] as const) {
					const allowed = tolerance(
						metric === "accuracy" ? was.accuracySd : was.evidenceSd
					);
					if (now[metric] < was[metric] - allowed - EPSILON) {
						failures.push(
							`${at}: ${metric} ${now[metric]} < baseline ${was[metric]} - ${round(allowed, 3)}`
						);
					}
				}
			}
			const tokenLimit = was.contextTokens * (1 + TOKEN_GROWTH_TOLERANCE);
			if (now.contextTokens > tokenLimit + EPSILON) {
				failures.push(
					`${at}: context tokens ${now.contextTokens} > baseline ${was.contextTokens} + ${TOKEN_GROWTH_TOLERANCE * 100}%`
				);
			}
		}
	}
	return failures;
}

const delta = (now: number, was: number | undefined, digits = 0) =>
	was === undefined
		? ""
		: ` (${now - was >= 0 ? "+" : ""}${(now - was).toFixed(digits)})`;

/** One table per reader, one row per category, every measure its own column. */
export function formatReport(report: Report, baseline?: Report): string {
	const lines: string[] = [];
	for (const reader of READERS) {
		lines.push(
			`\n${reader}`,
			"category    n   result              evidence  p50 ms  p95 ms  ctx tokens     cost/q $"
		);
		for (const category of CATEGORIES) {
			const c = report[reader][category];
			if (!c) {
				continue;
			}
			const b = baseline?.[reader]?.[category];
			const result =
				c.kind === "privacy"
					? `${c.pass ? "PASS" : "FAIL"} ${c.leaks} leaks${delta(c.leaks, b?.kind === "privacy" ? b.leaks : undefined)}`
					: `${c.accuracy.toFixed(2)}${c.accuracySd ? `±${c.accuracySd.toFixed(2)}` : ""}${delta(c.accuracy, b?.kind === "scored" ? b.accuracy : undefined, 2)}`;
			const evidence = c.kind === "scored" ? c.evidence.toFixed(2) : "-";
			lines.push(
				[
					category.padEnd(10),
					String(c.n).padStart(3),
					result.padEnd(19),
					evidence.padStart(8),
					String(c.latencyP50Ms).padStart(7),
					String(c.latencyP95Ms).padStart(7),
					`${c.contextTokens}${delta(c.contextTokens, b?.contextTokens)}`.padStart(
						11
					),
					c.costUsd.toFixed(5).padStart(11),
				].join(" ")
			);
		}
	}
	return lines.join("\n");
}

/** One persona's write into memory, as `ingestPersona` measures it. */
export interface WriteResult {
	embedMs: number;
	profileMs: number;
	profileWritten: boolean;
	sessions: number;
}

/**
 * The write side, reported apart from the readers: embedding time per
 * session, the memory profile writer's time, and how often it wrote one.
 */
export interface WriteReport {
	embedMsPerSessionP50: number;
	personas: number;
	profileMsP50: number;
	profileMsP95: number;
	/** Share of personas whose memory profile got written. */
	profilesWritten: number;
}

export function summarizeWrites(writes: WriteResult[]): WriteReport {
	const profileMs = writes.map((w) => w.profileMs);
	return {
		embedMsPerSessionP50: Math.round(
			percentile(
				writes.map((w) => w.embedMs / w.sessions),
				0.5
			)
		),
		personas: writes.length,
		profileMsP50: Math.round(percentile(profileMs, 0.5)),
		profileMsP95: Math.round(percentile(profileMs, 0.95)),
		profilesWritten: round(
			mean(writes.map((w) => (w.profileWritten ? 1 : 0))),
			3
		),
	};
}

/** The write side fails the gate only if fewer memory profiles get written. */
export function compareWrites(now: WriteReport, was: WriteReport): string[] {
	return now.profilesWritten < was.profilesWritten - EPSILON
		? [
				`write: profiles written ${now.profilesWritten} < baseline ${was.profilesWritten}`,
			]
		: [];
}

export function formatWrites(w: WriteReport): string {
	return `\nwrite: ${w.personas} personas, profiles written ${w.profilesWritten}, embed ${w.embedMsPerSessionP50} ms/session p50, profile p50 ${w.profileMsP50} ms, p95 ${w.profileMsP95} ms`;
}

/** What `baseline.json` holds: the report and what produced it. */
export interface Baseline {
	/** The card writer's cases (#1114); absent in a baseline recorded before them. */
	cards?: CardsReport;
	commit: string;
	deployment: string;
	models: { answer: string; judge: string; embedding: string; writer: string };
	personas: number;
	questions: number;
	recordedAt: string;
	report: Report;
	/** Runs averaged into `report`; absent in a baseline recorded from one run. */
	runs?: number;
	write: WriteReport;
}
