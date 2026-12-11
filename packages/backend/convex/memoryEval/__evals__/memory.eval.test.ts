/**
 * The memory eval (#1074): seeds the synthetic personas into your own dev
 * deployment, writes them into memory as production does, asks every
 * question through each reader of memory, and gates the result against the
 * recorded baseline. `bun run test:evals:memory`; it spends model money
 * (about $10 a full run) on the deployment's own keys.
 *
 *   MEMORY_EVAL_PERSONAS=3        a quick run over the first few personas: reported, not gated
 *   MEMORY_EVAL_RECORD=1          a full run that records baseline.json instead of comparing
 *   MEMORY_EVAL_BASELINE=<file>   compare against another baseline (the gate: the base branch's)
 *
 * The full report (every context, reply and verdict) goes to
 * node_modules/.cache/memory-eval/; the tables print to stdout.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REFLECTION_CONSOLIDATION_MODEL } from "../../ai/providers/anthropic";
import { ANSWER_MODEL, JUDGE_MODEL } from "../run";
import {
	commit,
	convexRun,
	finish,
	ownDeployment,
	pool,
	prepare,
} from "./deployment.eval";
import { PERSONAS, type Persona } from "./personas.eval";
import {
	type Baseline,
	compareToBaseline,
	compareWrites,
	formatReport,
	formatWrites,
	PRICED_ANSWER_MODEL,
	type QuestionResult,
	type RawReply,
	type Report,
	scoreReply,
	summarize,
	summarizeWrites,
	type WriteReport,
	type WriteResult,
} from "./report.eval";

const BASELINE = path.join(import.meta.dirname, "baseline.json");
const COMPARE_TO = process.env.MEMORY_EVAL_BASELINE || BASELINE;
const OUT = path.join(
	import.meta.dirname,
	"../../../node_modules/.cache/memory-eval"
);
const CONCURRENCY = 5;
const RUN_TIMEOUT_MS = 60 * 60 * 1000;

const subset = Number(process.env.MEMORY_EVAL_PERSONAS) || 0;
const personas = subset ? PERSONAS.slice(0, subset) : PERSONAS;
const record = process.env.MEMORY_EVAL_RECORD === "1";
// vitest.setup silences console; the report has to reach the terminal.
const print = (s: string) => process.stdout.write(`${s}\n`);
const readBaseline = (): Baseline | null =>
	existsSync(COMPARE_TO)
		? (JSON.parse(readFileSync(COMPARE_TO, "utf8")) as Baseline)
		: null;

async function evaluate(
	target: ReturnType<typeof ownDeployment>,
	run: string,
	persona: Persona
) {
	const { profileId, sessionIds } = await convexRun<{
		profileId: string;
		sessionIds: string[];
	}>(target, "memoryEval/seed:seedPersona", {
		now: Date.now(),
		personaId: persona.id,
		run,
		sessions: persona.sessions,
	});
	const ingest = await convexRun<{
		consolidated: boolean;
		embedMs: number;
		profileMs: number;
	}>(target, "memoryEval/run:ingestPersona", { profileId, sessionIds });
	const replies = await convexRun<RawReply[]>(
		target,
		"memoryEval/run:askPersona",
		{
			profileId,
			questions: persona.questions.map((q) => ({
				ask: q.ask,
				expect: q.expect,
				forbidden: q.forbidden,
				id: q.id,
				wrong: q.wrong,
			})),
		}
	);
	print(
		`${persona.id}: ${persona.sessions.length} sessions, profile ${ingest.consolidated ? "written" : "NOT written"}`
	);
	const results = replies.map((raw) => {
		const q = persona.questions.find((x) => x.id === raw.questionId);
		if (!q) {
			throw new Error(`unknown question ${raw.questionId}`);
		}
		return scoreReply(raw, q, persona.id);
	});
	const write: WriteResult = {
		embedMs: ingest.embedMs,
		profileMs: ingest.profileMs,
		profileWritten: ingest.consolidated,
		sessions: persona.sessions.length,
	};
	return { personaId: persona.id, replies, results, write };
}

describe("memory eval (#1074)", () => {
	const target = ownDeployment();
	let report: Report;
	let write: WriteReport;
	let results: QuestionResult[] = [];

	beforeAll(async () => {
		// Before any money is spent.
		if (record && subset) {
			throw new Error("record a baseline from the full set only");
		}
		if (ANSWER_MODEL !== PRICED_ANSWER_MODEL) {
			throw new Error(
				`the reply model is now ${ANSWER_MODEL}: update ANSWER_INPUT_USD_PER_TOKEN in report.eval.ts`
			);
		}
		prepare(target);
		const run = `r${Date.now()}`;
		await convexRun(target, "memoryEval/seed:retireEarlierRuns", { run });

		const runs = await pool(personas, CONCURRENCY, (p) =>
			evaluate(target, run, p)
		);
		results = runs.flatMap((r) => r.results);
		report = summarize(results);
		write = summarizeWrites(runs.map((r) => r.write));

		mkdirSync(OUT, { recursive: true });
		const file = path.join(OUT, `${run}.json`);
		writeFileSync(file, JSON.stringify({ report, runs, write }, null, "\t"));
		print(formatReport(report, record ? undefined : readBaseline()?.report));
		print(formatWrites(write));
		print(`\nFull report: ${file}`);

		if (record) {
			const next: Baseline = {
				commit: commit(),
				deployment: target.label.split(":")[0] ?? "dev",
				models: {
					answer: ANSWER_MODEL,
					embedding: "text-embedding-3-small",
					judge: JUDGE_MODEL,
					writer: REFLECTION_CONSOLIDATION_MODEL,
				},
				personas: personas.length,
				questions: personas.reduce((n, p) => n + p.questions.length, 0),
				recordedAt: new Date().toISOString(),
				report,
				write,
			};
			writeFileSync(BASELINE, `${JSON.stringify(next, null, "\t")}\n`);
			print(`Recorded ${BASELINE}`);
		}
	}, RUN_TIMEOUT_MS);

	afterAll(() => finish(target));

	it("answers every question through every reader", () => {
		const expected = personas.reduce((n, p) => n + p.questions.length, 0) * 2;
		expect(results.length).toBe(expected);
	});

	it.skipIf(record || subset > 0)("holds the recorded baseline", () => {
		const baseline = readBaseline();
		if (!baseline) {
			throw new Error(
				`no baseline at ${COMPARE_TO}: record one with MEMORY_EVAL_RECORD=1`
			);
		}
		expect([
			...compareToBaseline(report, baseline.report),
			...compareWrites(write, baseline.write),
		]).toEqual([]);
	});
});
