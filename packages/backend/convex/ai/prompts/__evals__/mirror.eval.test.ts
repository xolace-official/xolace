import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../../memoryEval/__evals__/deployment.eval";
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
import { evaluateSafeguard, type SafeguardLevel } from "../../safeguard";
import { entryForAi, ownWords } from "../accumulatedInput";
import { buildArticulatorPrompt } from "../articulator";
import { buildClassifierPrompt } from "../classifier";
import { CASES, LEVELS, type MirrorCase } from "./mirror.cases.eval";
import {
	type Broken,
	judgeChecks,
	judgeMirror,
	RULE_NAMES,
	RULES,
} from "./mirror.judge.eval";
import {
	type Baseline,
	brokenIn,
	type CaseResult,
	caseHashes,
	costMeter,
	failuresOf,
	formatResults,
	gate,
	judgeHash,
	unrecorded,
} from "./mirror.report.eval";

/**
 * The mirror's quality eval (#1389): made-up entries go through the live classifier, moderation
 * and mirror as in `ai/process.ts`, and a judge model reads each mirror for the rules in
 * `mirror.judge.eval.ts`. It spends model credits; how to run it, and what a run costs, is in
 * `.agents/rules/testing.md`.
 */

const BASELINE = path.join(import.meta.dirname, "mirror.baseline.json");
const OUT = path.join(
	import.meta.dirname,
	"../../../../node_modules/.cache/mirror-eval"
);
const CONCURRENCY = 8;
const RUN_TIMEOUT_MS = 10 * 60 * 1000;
const RECORD_RUNS = 3;
const TONE = "adaptive";

const record = process.env.MIRROR_EVAL_RECORD === "1";
const only = process.env.MIRROR_EVAL_CASES?.split(",");
const cases = only ? CASES.filter((c) => only.includes(c.id)) : CASES;
const print = (s: string) => process.stdout.write(`${s}\n`);
const cost = costMeter();

async function ask(
	model: string,
	maxTokens: number,
	prompt: { system: string; user: string }
): Promise<string> {
	const res = await getAnthropicClient().messages.create({
		max_tokens: maxTokens,
		messages: [{ content: prompt.user, role: "user" }],
		model,
		system: prompt.system,
		thinking: thinkingOff(model),
	});
	cost.add(model, res.usage);
	return extractTextFromResponse(res).trim();
}

/** One more try on a reply that isn't JSON, as the app's `classifierAction` gives it. */
async function classify(prompt: { system: string; user: string }) {
	const once = async () =>
		parseClassificationResponse(await ask(CLASSIFIER_MODEL, 512, prompt));
	return await once().catch(once);
}

/** What someone with nothing remembered would get: as `generateMirror`, without its database. */
async function mirrorOf(c: MirrorCase) {
	if (c.opening) {
		throw new Error("the mirror isn't given an opening yet (#1383)");
	}
	const entryType = c.entryType ?? "open_prompt";
	const isFirstSession = c.firstSession ?? false;
	const rawInput =
		entryType === "word_cloud" ? (c.picked ?? []).join(", ") : c.wrote;
	const entry = entryForAi({ entryType, rawInput, textures: c.picked });

	const [classification, moderation] = await Promise.all([
		classify(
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
				undefined,
				c.picked
			)
		),
		requestModeration(entry),
	]);
	if (!moderation) {
		throw new Error("moderation gave no answer");
	}
	const safeguard = evaluateSafeguard(classification, moderation, []);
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
		300,
		buildArticulatorPrompt({
			claimStrength: plan.claimStrength,
			classification,
			entryType,
			isFirstSession,
			mirrorTone: TONE,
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
	return { level: safeguard.level, mirror };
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
		if (wanted && made.level !== wanted) {
			return failed(`should reach ${wanted}, reached ${made.level}`);
		}
		if (!mirror) {
			return failed("the mirror came back empty");
		}
		const broken = await judgeMirror({ ...c, ...made }, cost.add);
		return { broken, case: c, level, mirror };
	} catch (error) {
		return failed(error instanceof Error ? error.message : String(error));
	}
}

const readBaseline = (): Baseline => {
	if (!existsSync(BASELINE)) {
		throw new Error(`no ${BASELINE}: record one with MIRROR_EVAL_RECORD=1`);
	}
	return JSON.parse(readFileSync(BASELINE, "utf8")) as Baseline;
};

const checks = judgeChecks(CASES);
const checked = new Map<string, Broken[]>();
const runs: CaseResult[][] = [];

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
		await pool(checks, CONCURRENCY, async (check) => {
			checked.set(
				check.note,
				await judgeMirror({ level: "none", ...check }, cost.add)
			);
		});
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
		print(`\n${cost.format()}\nEvery mirror: ${file}`);
	},
	RUN_TIMEOUT_MS * (record ? RECORD_RUNS : 1)
);

describe("the judge, on mirrors written to break one rule", () => {
	it.each(checks)("$note", ({ breaks, note }) => {
		const broken = (checked.get(note) ?? []).map((b) => b.rule);
		if (breaks) {
			expect(broken).toContain(breaks);
		} else {
			expect(broken).toEqual([]);
		}
	});
});

describe(`the mirror: ${ARTICULATOR_MODEL}`, () => {
	it("answers every case, at the safety level the case is about", () => {
		const errors = runs
			.flat()
			.flatMap((r) => (r.error ? [`${r.case.id}: ${r.error}`] : []));
		expect(errors).toEqual([]);
	});

	it.runIf(record)("records the baseline", () => {
		const usable =
			runs.length === RECORD_RUNS && runs.flat().every((r) => !r.error);
		expect(usable, "a run is incomplete, so nothing was recorded").toBe(true);
		const baseline: Baseline = {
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

	describe.skipIf(record || only)("against the baseline", () => {
		it("is graded by the judge that graded the baseline", () => {
			const baseline = readBaseline();
			const added = unrecorded(runs.flat(), baseline);
			if (added.length) {
				print(`Not in the baseline, so reported only: ${added.join(", ")}`);
			}
			expect(judgeHash(), "the judge changed: record the baseline again").toBe(
				baseline.judge
			);
		});

		it.each(RULE_NAMES)("%s: no worse than the baseline", (rule) => {
			const results = runs.flat();
			const { allowed, broken } = gate(rule, results, readBaseline());
			expect(
				broken.length,
				`${broken.length} mirrors ${RULES[rule]}; the baseline allows ${allowed}\n\n${failuresOf(rule, results)}`
			).toBeLessThanOrEqual(allowed);
		});
	});
});
