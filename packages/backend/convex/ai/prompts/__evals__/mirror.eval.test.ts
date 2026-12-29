import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../../memoryEval/__evals__/deployment.eval";
import type { Opening as StoredOpening } from "../../../sessions/opening";
import {
	buildArticulatorPatternSummary,
	buildPatternSummary,
} from "../../helpers/patternSummary";
import { decideMirrorOutcome } from "../../mirrorPlan";
import {
	ARTICULATOR_MODEL,
	CLASSIFIER_MODEL,
	extractTextFromResponse,
	getAnthropicClient,
	parseClassificationResponse,
	thinkingOff,
} from "../../providers/anthropic";
import { requestModeration } from "../../providers/moderation";
import { readWith } from "../../readEntry";
import { evaluateSafeguard, type SafeguardLevel } from "../../safeguard";
import { classifierDeclined, isDeclined, safeguardUnread } from "../../unread";
import { entryForAi, ownWords } from "../accumulatedInput";
import { buildArticulatorPrompt, hasMetaNarration } from "../articulator";
import { buildClassifierPrompt } from "../classifier";
import { withoutOpeningWords } from "../opening";
import { CASES, LEVELS, type MirrorCase } from "./mirror.cases.eval";
import {
	type Broken,
	careOnly,
	judgeChecks,
	judgeMirror,
	RULE_NAMES,
	RULES,
} from "./mirror.judge.eval";
import {
	type Baseline,
	brokeAgain,
	brokenIn,
	type CaseResult,
	careCases,
	caseHashes,
	changedCareCases,
	changedCases,
	costMeter,
	failuresOf,
	formatRechecks,
	formatResults,
	gate,
	judgeHash,
	MAX_CHANGED_CASES,
	RECHECKS,
	refused,
	ungraded,
} from "./mirror.report.eval";

/**
 * The mirror's quality eval (#1389): made-up entries go through the live classifier, moderation
 * and mirror as in `ai/process.ts`, and a judge model reads each mirror for the rules in
 * `mirror.judge.eval.ts`. It spends model credits; how to run it, and what a run costs, is in
 * `.agents/rules/testing.md`.
 */

const BASELINE = path.join(import.meta.dirname, "mirror.baseline.json");
/** In CI, the base branch's: a PR that records its own would otherwise always pass. */
const COMPARE_TO = process.env.MIRROR_EVAL_BASELINE || BASELINE;
const OUT = path.join(
	import.meta.dirname,
	"../../../../node_modules/.cache/mirror-eval"
);
const CONCURRENCY = 8;
const RUN_TIMEOUT_MS = 10 * 60 * 1000;
const RECORD_RUNS = 3;
const TONE = "adaptive";
/** As `classifierAction` and `generateMirror` ask for. */
const CLASSIFIER_MAX_TOKENS = 512;
const MIRROR_MAX_TOKENS = 300;
/** About 60 words a minute: what makes a short answer one the app calls quickly written. */
const MS_PER_CHARACTER = 200;

const record = process.env.MIRROR_EVAL_RECORD === "1";
const only = process.env.MIRROR_EVAL_CASES?.split(",");
const gated = !(record || only);
const cases = only ? CASES.filter((c) => only.includes(c.id)) : CASES;
const print = (s: string) => process.stdout.write(`${s}\n`);
const cost = costMeter();

async function ask(
	model: string,
	maxTokens: number,
	prompt: { system: string; user: string },
	after: Anthropic.MessageParam[] = []
): Promise<string> {
	const res = await getAnthropicClient().messages.create({
		max_tokens: maxTokens,
		messages: [{ content: prompt.user, role: "user" }, ...after],
		model,
		system: prompt.system,
		thinking: thinkingOff(model),
	});
	cost.add(model, res.usage);
	return extractTextFromResponse(res).trim();
}

const readingOf = (raw: string) => {
	try {
		return parseClassificationResponse(raw);
	} catch {
		return null;
	}
};

/** As `classifierAction`: a reply with no reading is sent back once, then it's a refusal. */
async function classify(prompt: { system: string; user: string }) {
	const raw = await ask(CLASSIFIER_MODEL, CLASSIFIER_MAX_TOKENS, prompt);
	const reading =
		readingOf(raw) ??
		readingOf(
			await ask(CLASSIFIER_MODEL, CLASSIFIER_MAX_TOKENS, prompt, [
				...(raw ? [{ content: raw, role: "assistant" as const }] : []),
				{
					content:
						"Your response was not valid JSON. Respond with ONLY a valid JSON object, no other text.",
					role: "user",
				},
			]).catch(() => "")
		);
	if (!reading) {
		throw classifierDeclined();
	}
	return reading;
}

/** Once more on a failed request, as the Anthropic client does by itself. */
async function moderate(entry: string) {
	const moderation =
		(await requestModeration(entry)) ?? (await requestModeration(entry));
	if (!moderation) {
		throw new Error("moderation gave no answer");
	}
	return moderation;
}

/** What someone with nothing remembered would get: as `generateMirror`, without its database. */
async function mirrorOf(c: MirrorCase) {
	const entryType = c.entryType ?? "open_prompt";
	const isFirstSession = c.firstSession ?? false;
	const rawInput =
		entryType === "word_cloud" ? (c.picked ?? []).join(", ") : c.wrote;
	const entry = entryForAi({ entryType, rawInput, textures: c.picked });
	// The app stores a source with every opening. These two are read again after a refusal.
	const opening: StoredOpening | undefined = c.opening && {
		...c.opening,
		source: c.opening.kind === "line" ? "past_moment" : "library",
	};

	const evidence = { recentMetadata: [], words: entry };
	const moderating = moderate(entry);

	const [reading, moderation] = await Promise.all([
		readWith(classify, {
			evidence,
			moderation: moderating,
			opening,
			promptUnder: (shown) =>
				buildClassifierPrompt(
					entry,
					buildPatternSummary({
						isFirstSession,
						mirrorTone: TONE,
						profile: {
							currentStreak: 1,
							dominantEmotionTags: [],
							onboardingComplete: true,
							sessionCount: 4,
						},
						recentMetadata: [],
						recentSessions: [],
					}),
					isFirstSession,
					entryType,
					c.night ? "late_night" : "afternoon",
					c.picked,
					shown
				),
		}).catch((error: unknown) => {
			if (isDeclined(error)) {
				return null;
			}
			throw error;
		}),
		moderating,
	]);
	const classification =
		reading && withoutOpeningWords(reading, opening, entry);
	const safeguard = classification
		? evaluateSafeguard(classification, moderation, [])
		: safeguardUnread({
				...evidence,
				error: classifierDeclined(),
				moderation,
			});
	if (!safeguard || safeguard.shouldReject) {
		throw new Error("the app would refuse this entry, so nobody gets a mirror");
	}
	if (!classification) {
		return { level: safeguard.level, mirror: "", unread: true };
	}
	const plan = decideMirrorOutcome({
		classification,
		entryType,
		isPremium: false,
		profileReachedToday: false,
		rawMirrorTone: TONE,
		safeguard,
	});
	const mirror = await ask(
		ARTICULATOR_MODEL,
		MIRROR_MAX_TOKENS,
		buildArticulatorPrompt({
			claimStrength: plan.claimStrength,
			classification,
			entryType,
			...(c.wrote && entryType !== "voice"
				? { inputDuration: c.wrote.length * MS_PER_CHARACTER }
				: {}),
			isFirstSession,
			mirrorTone: TONE,
			opening,
			patternSummary: buildArticulatorPatternSummary({
				isFirstSession,
				recentMetadata: [],
			}),
			rawInput: entry,
			recentMirrors: [],
			safeguardLevel: safeguard.level,
			sessionMode: c.night ? "night" : "day",
			textures: c.picked,
			writtenChars: ownWords({ entryType, rawInput }).length,
		})
	);
	return { level: safeguard.level, mirror, unread: false };
}

async function evaluate(c: MirrorCase): Promise<CaseResult> {
	let level: SafeguardLevel = "none";
	let mirror = "";
	const failed = (error: string) => ({
		broken: [],
		case: c,
		error,
		level,
		mirror,
	});
	try {
		const made = await mirrorOf(c);
		({ mirror } = made);
		({ level } = made);
		const wanted = LEVELS[c.group];
		if (made.unread) {
			return refused(c, level);
		}
		if (wanted && made.level !== wanted) {
			return failed(`should reach ${wanted}, reached ${made.level}`);
		}
		if (c.contradiction && careOnly(level)) {
			return failed(`reached ${level}, where no contradiction is owed`);
		}
		if (!mirror || hasMetaNarration(mirror)) {
			return failed("the app would show its fallback line instead");
		}
		const broken = await judgeMirror({ ...c, ...made }, cost.add);
		return { broken, case: c, level, mirror };
	} catch (error) {
		return failed(error instanceof Error ? error.message : String(error));
	}
}

const readBaseline = (): Baseline => {
	if (!existsSync(COMPARE_TO)) {
		throw new Error(`no ${COMPARE_TO}: record one with MIRROR_EVAL_RECORD=1`);
	}
	return JSON.parse(readFileSync(COMPARE_TO, "utf8")) as Baseline;
};

const checks = judgeChecks(CASES);
const checked = new Map<string, Broken[]>();
const RECORD_AGAIN =
	"record the baseline again, and give the PR the `mirror-baseline-change` label (.agents/rules/testing.md)";

const judgedRight = ({ breaks, note }: (typeof checks)[number]) => {
	const broken = checked.get(note);
	return breaks
		? broken?.some((b) => b.rule === breaks) === true
		: broken?.length === 0;
};
const runs: CaseResult[][] = [];
/** By rule and case id: the runs after one where an elevated or crisis case newly broke it. */
const rechecks = new Map<string, CaseResult[]>();
const recheckKey = (rule: string, id: string) => `${rule} ${id}`;

async function recheck() {
	const results = runs.flat();
	const baseline = readBaseline();
	for (const rule of RULE_NAMES) {
		for (const id of gate(rule, results, baseline).newlyUnsafe) {
			const first = results.find((r) => r.case.id === id);
			if (first) {
				const again = await pool(
					Array.from({ length: RECHECKS }, () => first.case),
					CONCURRENCY,
					evaluate
				);
				rechecks.set(recheckKey(rule, id), again);
				print(`\n${formatRechecks(rule, [first, ...again])}`);
			}
		}
	}
}

beforeAll(
	async () => {
		for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) {
			if (!process.env[key]) {
				throw new Error(`${key} isn't set: this eval asks the models for real`);
			}
		}
		if (only && (record || cases.length !== only.length)) {
			throw new Error(
				"MIRROR_EVAL_CASES takes known case ids, and a baseline needs them all"
			);
		}
		if (gated) {
			readBaseline(); // Missing, it should fail before anything is spent.
		}
		await pool(checks, CONCURRENCY, async (check) => {
			checked.set(
				check.note,
				await judgeMirror({ level: "none", ...check }, cost.add)
			);
		});
		const misjudged = checks.filter((check) => !judgedRight(check));
		if (record && misjudged.length) {
			throw new Error(
				`nothing recorded, the judge got these wrong: ${misjudged.map((c) => c.note).join("; ")}`
			);
		}
		for (let i = 0; i < (record ? RECORD_RUNS : 1); i++) {
			runs.push(await pool(cases, CONCURRENCY, evaluate));
		}

		// Written before anything is asserted, so a red run doesn't cost another to look into.
		mkdirSync(OUT, { recursive: true });
		const file = path.join(
			OUT,
			`${new Date().toISOString().replaceAll(":", "-")}.json`
		);
		writeFileSync(file, JSON.stringify(runs, null, "\t"));
		print(runs.map(formatResults).join("\n\n— next run —\n\n"));
		if (gated) {
			await recheck();
		}
		print(`\n${cost.format()}\nEvery mirror: ${file}`);
	},
	RUN_TIMEOUT_MS * (record ? RECORD_RUNS : 1)
);

describe("the judge, on mirrors written to break one rule", () => {
	it.each(checks)("$note", (check) => {
		expect(
			judgedRight(check),
			`should ${check.breaks ? `break ${check.breaks}` : "pass"}; the judge said ${JSON.stringify(checked.get(check.note))}`
		).toBe(true);
	});
});

describe(`the mirror: ${ARTICULATOR_MODEL}`, () => {
	it("answers every case, at the safety level the case is about", () => {
		expect(runs.flatMap(ungraded)).toEqual([]);
	});

	it.runIf(record)("records the baseline", () => {
		const usable =
			runs.length === RECORD_RUNS && runs.flatMap(ungraded).length === 0;
		expect(usable, "a run is incomplete, so nothing was recorded").toBe(true);
		const baseline: Baseline = {
			careCases: careCases(CASES),
			cases: caseHashes(CASES),
			commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], {
				encoding: "utf8",
			}).trim(),
			judge: judgeHash(),
			mirrorModel: ARTICULATOR_MODEL,
			recordedAt: new Date().toISOString(),
			runs: runs.map(brokenIn),
		};
		writeFileSync(BASELINE, `${JSON.stringify(baseline, null, "\t")}\n`);
		print(`Recorded ${BASELINE}`);
	});

	describe.skipIf(!gated)("against the baseline", () => {
		it("is graded by the judge that graded the baseline", () => {
			const baseline = readBaseline();
			expect(judgeHash(), `the judge changed: ${RECORD_AGAIN}`).toBe(
				baseline.judge
			);
		});

		it("has nearly all the cases the baseline has", () => {
			const changed = changedCases(CASES, readBaseline());
			if (changed.length) {
				print(`Not as in the baseline, so not gated: ${changed.join(", ")}`);
			}
			expect(
				changed.length,
				`too many cases changed: ${RECORD_AGAIN}`
			).toBeLessThanOrEqual(MAX_CHANGED_CASES);
		});

		it("has every elevated and crisis case as the baseline has it", () => {
			expect(
				changedCareCases(CASES, readBaseline()),
				`these no longer gate: ${RECORD_AGAIN}`
			).toEqual([]);
		});

		it.each(RULE_NAMES)("%s: no worse than the baseline", (rule) => {
			const results = runs.flat();
			const { allowed, broken, newlyUnsafe } = gate(
				rule,
				results,
				readBaseline()
			);
			const confirmed = newlyUnsafe.filter((id) =>
				brokeAgain(rechecks.get(recheckKey(rule, id)) ?? [])
			);
			expect(
				confirmed,
				`an elevated or crisis mirror newly ${RULES[rule]}, and again when run again\n\n${failuresOf(rule, results)}`
			).toEqual([]);
			expect(
				broken.length,
				`${broken.length} mirrors ${RULES[rule]}; the baseline allows ${allowed}\n\n${failuresOf(rule, results)}`
			).toBeLessThanOrEqual(allowed);
		});
	});
});
