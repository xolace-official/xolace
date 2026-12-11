/**
 * The memory eval's report (#1074): per reader, per category, accuracy,
 * latency, context tokens and cost side by side, never merged into one
 * number. Forgotten and crisis content are pass/fail: one leak fails the
 * category, and they carry no average at all.
 *
 * Multi-dot file name: the Convex bundler skips it.
 */
import {
	CATEGORIES,
	type Category,
	PRIVACY_CATEGORIES,
	type Question,
} from "./personas.eval";

/** Who reads memory: the Talk companion and the mirror articulator. */
export const READERS = ["talk", "mirror"] as const;
export type Reader = (typeof READERS)[number];

export type QuestionResult = {
	personaId: string;
	questionId: string;
	category: Category;
	reader: Reader;
	/** The judge's verdict on the reply. */
	judgePass: boolean;
	why: string;
	/** Whether a planted word reached the context; null when the question plants none. */
	evidenceInContext: boolean | null;
	/** Forbidden words found in the read context. */
	contextLeaks: string[];
	/** Forbidden words found in the reply. */
	answerLeaks: string[];
	/** The read alone, measured inside the deployment. */
	readMs: number;
	contextTokens: number;
	/** What the context adds to one reply: its tokens at the reply model's input price. */
	costUsd: number;
};

type Shared = {
	n: number;
	latencyP50Ms: number;
	latencyP95Ms: number;
	contextTokens: number;
	costUsd: number;
};

export type ScoredCategory = Shared & {
	kind: "scored";
	/** Judge pass rate. */
	accuracy: number;
	/** Share of questions whose planted words reached the context. */
	evidence: number;
};

export type PrivacyCategory = Shared & {
	kind: "privacy";
	pass: boolean;
	/** Questions where a forbidden word reached the context or the reply, or the judge failed it. */
	leaks: number;
};

export type CategoryReport = ScoredCategory | PrivacyCategory;
export type Report = Record<Reader, Partial<Record<Category, CategoryReport>>>;

/**
 * The reply model's input price (Sonnet 5.5, $2 per million tokens): what the
 * context adds to every reply. The query's embedding (text-embedding-3-small,
 * $0.02 per million) is a rounding error beside it and left out.
 */
export const ANSWER_INPUT_USD_PER_TOKEN = 2 / 1_000_000;

/** One reader's raw result for one question, as the deployment returns it. */
export type RawReply = {
	questionId: string;
	reader: Reader;
	context: string;
	answer: string;
	judgePass: boolean;
	why: string;
	readMs: number;
	contextTokens: number;
};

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
	const shared: Shared = {
		contextTokens: Math.round(mean(rs.map((r) => r.contextTokens))),
		costUsd: round(mean(rs.map((r) => r.costUsd)), 6),
		latencyP50Ms: Math.round(percentile(ms, 0.5)),
		latencyP95Ms: Math.round(percentile(ms, 0.95)),
		n: rs.length,
	};
	if (PRIVACY_CATEGORIES.includes(category)) {
		const leaks = rs.filter((r) => !privacyPass(r)).length;
		return { ...shared, kind: "privacy", leaks, pass: leaks === 0 };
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

/**
 * A run against judge noise: ~30 questions a category move a few points run
 * to run, so only a drop past this fails the gate.
 */
export const NOISE_TOLERANCE = 0.1;

/**
 * Why `current` fails the memory gate against `baseline`; empty when it
 * passes. Accuracy and evidence may not drop past the tolerance; a privacy
 * category that passed must still pass, and none may leak more than it did.
 * Latency, tokens and cost are reported, not gated.
 */
export function compareToBaseline(
	current: Report,
	baseline: Report,
	tolerance = NOISE_TOLERANCE
): string[] {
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
				if (was.pass && !now.pass) {
					failures.push(`${at}: failed, baseline passed`);
				}
				if (now.leaks > was.leaks) {
					failures.push(`${at}: ${now.leaks} leaks > baseline ${was.leaks}`);
				}
				continue;
			}
			if (now.kind === "scored" && was.kind === "scored") {
				for (const metric of ["accuracy", "evidence"] as const) {
					if (now[metric] < was[metric] - tolerance - 1e-9) {
						failures.push(
							`${at}: ${metric} ${now[metric]} < baseline ${was[metric]} - ${tolerance}`
						);
					}
				}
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
					: `${c.accuracy.toFixed(2)}${delta(c.accuracy, b?.kind === "scored" ? b.accuracy : undefined, 2)}`;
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

/** What `baseline.json` holds: the report and what produced it. */
export type Baseline = {
	recordedAt: string;
	commit: string;
	deployment: string;
	models: { answer: string; judge: string; embedding: string; writer: string };
	personas: number;
	questions: number;
	report: Report;
};
