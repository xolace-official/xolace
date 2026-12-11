/**
 * The memory eval (#1074): seeds the synthetic personas into your own dev
 * deployment, writes them into memory as production does, asks every
 * question through each reader of memory, and gates the result against the
 * recorded baseline. `bun run test:evals:memory`; it spends model money
 * (about $10 a full run) on the deployment's own keys.
 *
 *   MEMORY_EVAL_PERSONAS=3   a quick run over the first few personas: reported, not gated
 *   MEMORY_EVAL_RECORD=1     a full run that records baseline.json instead of comparing
 *
 * The full report (every context, reply and verdict) goes to
 * node_modules/.cache/memory-eval/; the tables print to stdout.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { REFLECTION_CONSOLIDATION_MODEL } from "../../ai/providers/anthropic";
import { ANSWER_MODEL, JUDGE_MODEL } from "../run";
import {
	commit,
	convexRun,
	ownDeployment,
	pool,
	prepare,
} from "./deployment.eval";
import { PERSONAS, type Persona } from "./personas.eval";
import {
	type Baseline,
	compareToBaseline,
	formatReport,
	type QuestionResult,
	type RawReply,
	type Report,
	scoreReply,
	summarize,
} from "./report.eval";

const BASELINE = path.join(import.meta.dirname, "baseline.json");
const OUT = path.join(
	import.meta.dirname,
	"../../../node_modules/.cache/memory-eval"
);
const CONCURRENCY = 5;

const subset = Number(process.env.MEMORY_EVAL_PERSONAS) || 0;
const personas = subset ? PERSONAS.slice(0, subset) : PERSONAS;
const record = process.env.MEMORY_EVAL_RECORD === "1";
// vitest.setup silences console; the report has to reach the terminal.
const print = (s: string) => process.stdout.write(`${s}\n`);
const readBaseline = (): Baseline | null =>
	existsSync(BASELINE)
		? (JSON.parse(readFileSync(BASELINE, "utf8")) as Baseline)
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
	return { ingest, personaId: persona.id, replies, results };
}

describe("memory eval (#1074)", () => {
	let report: Report;
	let results: QuestionResult[] = [];

	beforeAll(
		async () => {
			const target = ownDeployment();
			prepare(target);
			const run = `r${Date.now()}`;
			await convexRun(target, "memoryEval/seed:retireEarlierRuns", { run });

			const runs = await pool(personas, CONCURRENCY, (p) =>
				evaluate(target, run, p)
			);
			results = runs.flatMap((r) => r.results);
			report = summarize(results);

			mkdirSync(OUT, { recursive: true });
			const file = path.join(OUT, `${run}.json`);
			writeFileSync(file, JSON.stringify({ report, runs }, null, "\t"));
			print(formatReport(report, record ? undefined : readBaseline()?.report));
			print(`\nFull report: ${file}`);

			if (record) {
				if (subset) {
					throw new Error("record a baseline from the full set only");
				}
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
				};
				writeFileSync(BASELINE, `${JSON.stringify(next, null, "\t")}\n`);
				print(`Recorded ${BASELINE}`);
			}
		},
		60 * 60 * 1000
	);

	it("answers every question through every reader", () => {
		const expected = personas.reduce((n, p) => n + p.questions.length, 0) * 2;
		expect(results.length).toBe(expected);
	});

	it.skipIf(record || subset > 0)("holds the recorded baseline", () => {
		const baseline = readBaseline();
		if (!baseline) {
			throw new Error("no baseline recorded: run with MEMORY_EVAL_RECORD=1");
		}
		expect(compareToBaseline(report, baseline.report)).toEqual([]);
	});
});
