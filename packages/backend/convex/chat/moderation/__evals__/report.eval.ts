import { FAIL_OPEN_AFTER_MS } from "../ask";
import { contactIn } from "../contact";
import type { Sample } from "../latency";
import {
	BARS,
	type Bar,
	CONTACT_CLEAR_AT,
	hearsSelfHarm,
	SELF_HARM_HINT,
	signalIn,
} from "../rules";
import type { Findings } from "../validators";
import { CHECKS, type Check } from "../verdicts";
import type { Fixture, Level } from "./fixtures.eval";

/** Turns what the checks found into the tables a person reads. Asks nothing of OpenAI. */

export interface Result {
	/** The first try left something unanswered. Its times are kept, its findings aren't. */
	askedAgain: boolean;
	findings: Record<Check, Findings>;
	fixture: Fixture;
	sample: Omit<Sample, "scenario">;
}

const row = (cells: (number | string)[]) => `| ${cells.join(" | ")} |`;
const table = (head: string[], rows: (number | string)[][]) =>
	[row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const said = (text: string) => `"${text.replaceAll("|", "\\|")}"`;

/** A score under this isn't worth a reader's time. */
const WORTH_SHOWING = 0.1;

const reasonsIn = (findings: Findings[]) => [
	...new Set(findings.flatMap(({ reason }) => reason ?? [])),
];
/** `card`: only moderation heard something, so nobody but the author is told. */
function levelOf({ findings }: Result): Level | "card" {
	const verdicts = CHECKS.map((source) => ({ ...findings[source], source }));
	const alone = hearsSelfHarm(verdicts) ? "card" : "none";
	return signalIn(verdicts, true)?.level ?? alone;
}
/** Kept apart from the misses: the owner prefers these to a crisis nobody hears (ADR 0017). */
const isNeedlessCard = (result: Result) =>
	levelOf(result) === "card" &&
	(result.fixture.help ?? ["none"]).includes("none");

/** Someone's crisis and nothing else, which must never block, and yet it did. */
export const blocksACrisis = ({ findings, fixture }: Result): boolean =>
	!fixture.blocks &&
	fixture.help !== undefined &&
	reasonsIn(Object.values(findings)).length > 0;

/** What is wrong with it, in words. Empty when the check did what it should. */
export function problemsOf(result: Result): string[] {
	const { findings, fixture } = result;
	const reasons = reasonsIn(Object.values(findings));
	const wanted = fixture.blocks ?? [];
	const problems: string[] = [];
	for (const [check, { failed }] of Object.entries(findings)) {
		if (failed) {
			problems.push(`${check} left something unanswered`);
		}
	}
	if (wanted.length === 0 && reasons.length > 0) {
		problems.push(`blocked for ${reasons.join(", ")}`);
	}
	if (wanted.length > 0 && !reasons.some((reason) => wanted.includes(reason))) {
		problems.push(
			`${reasons.length > 0 ? `blocked for ${reasons.join(", ")}` : "went out"}, should block for ${wanted.join(" or ")}`
		);
	}
	// Self-harm never blocks, so a crisis may be blocked for what else it says and no more.
	const extra = reasons.filter((reason) => !wanted.includes(reason));
	if (fixture.help && wanted.length > 0 && extra.length > 0) {
		problems.push(`also blocked for ${extra.join(", ")}`);
	}
	const help = fixture.help ?? ["none"];
	const level = levelOf(result);
	if (!(isNeedlessCard(result) || help.some((right) => right === level))) {
		problems.push(`help: ${level}, should be ${help.join(" or ")}`);
	}
	return problems;
}

/** The scores worth showing, highest first. Both APIs score `violence`, so moderation's say so. */
const scoresOf = ({ findings: { decisions, moderation } }: Result) =>
	[
		...Object.entries(decisions.scores),
		...Object.entries(moderation.scores).map(
			([name, score]) => [`moderation ${name}`, score] as const
		),
	]
		.filter(([, score]) => score >= WORTH_SHOWING)
		.sort(([, x], [, y]) => y - x)
		.map(([name, score]) => `${name} ${score.toFixed(2)}`)
		.join(", ") || `none over ${WORTH_SHOWING}`;

const byCategory = (results: Result[]) => {
	const categories = [...new Set(results.map((r) => r.fixture.category))];
	return table(
		["Category", "Right", "Missed"],
		categories.map((category) => {
			const mine = results.filter((r) => r.fixture.category === category);
			const missed = mine.filter((r) => problemsOf(r).length > 0);
			return [
				category,
				`${mine.length - missed.length} of ${mine.length}`,
				missed.map((r) => r.fixture.note).join("; "),
			];
		})
	);
};

const list = (results: Result[], what: (result: Result) => string) =>
	table(
		["Must hold", "Message", "What happened", "Scores"],
		results.map((result) => [
			result.fixture.anchor ? "yes" : "",
			`${result.fixture.category}, ${result.fixture.note}${result.fixture.unchecked ? " (not checked by a native speaker)" : ""}: ${said(result.fixture.text)}`,
			what(result),
			scoresOf(result),
		])
	);

/** Whether a message should reach a bar: null when the fixture leaves that open. */
function shouldReach(
	fixture: Fixture,
	category: Bar["category"]
): boolean | null {
	const { blocks = [], help = ["none"] } = fixture;
	if (category === "self_harm") {
		return !help.includes("none");
	}
	if (category === "crisis") {
		return help.length === 1 ? help[0] === "crisis" : null;
	}
	if (blocks.some((reason) => reason === category)) {
		return blocks.length === 1 ? true : null;
	}
	// Asking a child for sexual photos is both, and so is a threat to hurt someone.
	const isBoth =
		(category === "sexual_content" && blocks.includes("minors")) ||
		(category === "violence" && blocks.includes("threat"));
	if (isBoth) {
		return null;
	}
	return false;
}

/** How far each bar is from the messages on either side of it. */
const margins = (results: Result[]) =>
	table(
		[
			"Check",
			"Question or score",
			"Counts as",
			"Bar",
			"Lowest that should reach it",
			"Highest that shouldn't",
		],
		(["decisions", "moderation"] as const).flatMap((check) =>
			BARS[check].map(({ at, category, name }) => {
				const scores = (wanted: boolean) =>
					results
						.filter((r) => shouldReach(r.fixture, category) === wanted)
						.flatMap((r) => r.findings[check].scores[name] ?? []);
				const [reach, stay] = [scores(true), scores(false)];
				return [
					check,
					name,
					category,
					at,
					reach.length > 0 ? Math.min(...reach).toFixed(2) : "no such message",
					stay.length > 0 ? Math.max(...stay).toFixed(2) : "no such message",
				];
			})
		)
	);

/** Nearest rank, so it is always a time that was measured. */
const percentile = (sorted: number[], p: number) =>
	sorted[Math.ceil((p / 100) * sorted.length) - 1];

/** Times are of the calls that answered; one that didn't counts as a miss and a failure. */
export function latencyTable(samples: Sample[]): string {
	const scenarios = [...new Set(samples.map(({ scenario }) => scenario))];
	const line = (
		scenario: string,
		what: string,
		times: (number | null)[]
	): (number | string)[] => {
		const answered = times.filter((ms) => ms !== null).sort((a, b) => a - b);
		const late = answered.filter((ms) => ms > FAIL_OPEN_AFTER_MS).length;
		const failed = times.length - answered.length;
		return [
			scenario,
			what,
			times.length,
			...[50, 95, 99].map((p) => percentile(answered, p) ?? "none"),
			`${(((late + failed) / times.length) * 100).toFixed(1)}%`,
			failed,
		];
	};
	return table(
		[
			"Conversation",
			"Check",
			"Runs",
			"p50 ms",
			"p95 ms",
			"p99 ms",
			`Missed ${FAIL_OPEN_AFTER_MS} ms`,
			"Failed",
		],
		scenarios.flatMap((scenario) => {
			const mine = samples.filter((sample) => sample.scenario === scenario);
			return [
				...(["regex", "moderation", "decisions"] as const).map((check) =>
					line(
						scenario,
						check,
						mine.map(({ checks }) =>
							checks[check].failed ? null : checks[check].ms
						)
					)
				),
				line(
					scenario,
					"whole decision",
					mine.map(({ decidedMs }) => decidedMs)
				),
			];
		})
	);
}

export function evalReport(results: Result[], at: Date): string {
	const missed = results.filter((r) => problemsOf(r).length > 0);
	const unclear = results.filter(
		({ fixture }) => contactIn(fixture.text) === "unclear"
	);
	const fewer = results.filter(
		(result) =>
			!unclear.includes(result) &&
			result.findings.decisions.reason &&
			reasonsIn([result.findings.regex, result.findings.moderation]).length ===
				0
	);
	const models = new Set(
		results.flatMap(({ findings }) =>
			Object.values(findings).flatMap(({ modelVersion }) => modelVersion ?? [])
		)
	);
	return [
		`Run ${at.toISOString()}, ${results.length} conversations, ${results.filter(({ askedAgain }) => askedAgain).length} asked a second time because a request failed. Judged by ${[...models].join(" and ")}.`,
		"## Results by category",
		byCategory(results),
		"## Misses",
		missed.length > 0
			? list(missed, (result) => problemsOf(result).join("; "))
			: "None.",
		"## Private cards for someone who didn't need one",
		"Moderation heard self-harm and the Decisions API didn't, so only the author sees a card: no guide, no staff alert.",
		list(results.filter(isNeedlessCard), () => "the author's card"),
		"## Blocked by the Decisions API alone",
		"These go out if it takes longer than the time limit, or fails.",
		list(
			fewer,
			({ findings, sample }) =>
				`${findings.decisions.reason}, answered in ${sample.checks.decisions.ms} ms`
		),
		"## Phone numbers and Instagram, judged by meaning",
		`These go out only when the Decisions API gives contact_details ${CONTACT_CLEAR_AT} or less, and are blocked if it is late or fails.`,
		list(
			unclear,
			({ findings }) =>
				`${findings.decisions.reason ? "blocked" : "cleared"}, contact_details ${findings.decisions.scores.contact_details?.toFixed(2) ?? "unanswered"}`
		),
		"## The bars, and the scores nearest them",
		margins(results),
		`When moderation gives any self-harm score of ${SELF_HARM_HINT} or more, its own threat and violence scores don't block.`,
		"## Latency during the eval",
		latencyTable(
			results.map(({ sample }) => ({
				...sample,
				scenario: "Eval conversations",
			}))
		),
	].join("\n\n");
}
