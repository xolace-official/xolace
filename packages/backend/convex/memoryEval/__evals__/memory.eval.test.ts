/**
 * The memory eval (#1074): seeds the synthetic personas into your own dev
 * deployment, writes them into memory as production does, asks every
 * question through each reader of memory, and gates the result against the
 * recorded baseline. `bun run test:evals:memory`; it spends model money
 * (about $10 a full run) on the deployment's own keys.
 *
 *   MEMORY_EVAL_PERSONAS=3        a quick run over the first few personas: reported, not gated
 *   MEMORY_EVAL_RECORD=1          full runs that record baseline.json instead of comparing
 *   MEMORY_EVAL_RUNS=<n>          run it n times and average (default 3 when recording, else 1)
 *   MEMORY_EVAL_BASELINE=<file>   compare against another baseline (the gate: the base branch's)
 *   MEMORY_EVAL_RESUME=<file>     carry on from the runs a failed run saved (its .partial.json), same commit only
 *
 * The full report (every context, reply and verdict) goes to
 * node_modules/.cache/memory-eval/; the tables print to stdout.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REFLECTION_CONSOLIDATION_MODEL } from "../../ai/providers/anthropic";
import { ANSWER_MODEL, JUDGE_MODEL } from "../run";
import { evalRunId } from "../seed";
import {
	commit,
	convexRun,
	finish,
	ownDeployment,
	pool,
	prepare,
	resumable,
	type SavedRuns,
} from "./deployment.eval";
import { PERSONAS, type Persona } from "./personas.eval";
import {
	averageRuns,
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
/** A baseline averages a few runs, so the gate knows how far judge noise moves a score. */
const RECORD_RUNS = 3;

const subset = Number(process.env.MEMORY_EVAL_PERSONAS) || 0;
const personas = subset ? PERSONAS.slice(0, subset) : PERSONAS;
const record = process.env.MEMORY_EVAL_RECORD === "1";
const runs = Number(process.env.MEMORY_EVAL_RUNS) || (record ? RECORD_RUNS : 1);
const resumeFrom = process.env.MEMORY_EVAL_RESUME;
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
	const sessionOf = (key: string) => {
		const id = sessionIds[persona.sessions.findIndex((s) => s.key === key)];
		if (!id) {
			throw new Error(`${persona.id}: no session ${key}`);
		}
		return id;
	};
	const ingest = await convexRun<{
		consolidated: boolean;
		embedMs: number;
		items: { origin: string; quote?: string; text: string; type: string }[];
		profileMs: number;
		profileWritten: boolean;
	}>(target, "memoryEval/run:ingestPersona", {
		forget: {
			askSessionId: sessionOf(persona.forget.askKey),
			plantSessionId: sessionOf(persona.forget.plantKey),
			topic: persona.forget.topic,
		},
		profileId,
		sessionIds,
	});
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
		`${persona.id}: ${persona.sessions.length} sessions, memory profile ${ingest.profileWritten ? "read" : "NOT read"}, semantic profile ${ingest.consolidated ? "written" : "not written"}`
	);
	// What extraction kept (#1078), to check the extraction policy by: no
	// numbers, addresses, surnames or inferred health specifics.
	for (const item of ingest.items) {
		print(
			`  item [${item.type}, ${item.origin}] ${item.text}${item.quote ? ` ("${item.quote}")` : ""}`
		);
	}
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
		profileWritten: ingest.profileWritten,
		sessions: persona.sessions.length,
	};
	return { personaId: persona.id, replies, results, write };
}

describe("memory eval (#1074)", () => {
	const target = ownDeployment();
	let report: Report;
	let write: WriteReport;
	const results: QuestionResult[] = [];

	beforeAll(async () => {
		// Before any money is spent.
		if (record && subset) {
			throw new Error("record a baseline from the full set only");
		}
		if (!Number.isInteger(runs) || runs < 1) {
			throw new Error(
				`MEMORY_EVAL_RUNS must be a whole number of runs, not ${runs}`
			);
		}
		if (ANSWER_MODEL !== PRICED_ANSWER_MODEL) {
			throw new Error(
				`the reply model is now ${ANSWER_MODEL}: update ANSWER_INPUT_USD_PER_TOKEN in report.eval.ts`
			);
		}
		prepare(target);

		// One after another: each run seeds its own people, and the runs share
		// one deployment's model rate limits.
		const finished: string[] = [];
		const reports: Report[] = [];
		const writes: WriteResult[] = [];
		const done: {
			run: string;
			personas: Awaited<ReturnType<typeof evaluate>>[];
		}[] = [];
		type Evaluated = Awaited<ReturnType<typeof evaluate>>;
		const at = { commit: commit(), personas: personas.length, runs };
		if (resumeFrom) {
			const saved = JSON.parse(
				readFileSync(resumeFrom, "utf8")
			) as SavedRuns<Evaluated>;
			for (const prior of resumable(saved, at)) {
				const priorResults = prior.personas.flatMap((r) => r.results);
				results.push(...priorResults);
				reports.push(summarize(priorResults));
				writes.push(...prior.personas.map((r) => r.write));
				done.push(prior);
				finished.push(prior.run);
			}
			print(
				`Resuming after ${done.length} saved run(s): ${finished.join(", ")}`
			);
		}
		mkdirSync(OUT, { recursive: true });
		for (let i = done.length; i < runs; i++) {
			const run = evalRunId(Date.now());
			await convexRun(target, "memoryEval/seed:retireEarlierRuns", {
				finished,
				run,
			});
			print(`\nRun ${i + 1} of ${runs} (${run})`);
			const evaluated = await pool(personas, CONCURRENCY, (p) =>
				evaluate(target, run, p)
			);
			const runResults = evaluated.flatMap((r) => r.results);
			results.push(...runResults);
			reports.push(summarize(runResults));
			writes.push(...evaluated.map((r) => r.write));
			done.push({ personas: evaluated, run });
			finished.push(run);
			// Saved after each run: a later run's failure loses none that finished.
			const partial = path.join(OUT, `${finished[0]}.partial.json`);
			const saved: SavedRuns<Evaluated> = { ...at, runs: done };
			writeFileSync(partial, JSON.stringify(saved));
			if (i < runs - 1) {
				print(`Saved ${done.length} run(s) to ${partial}`);
			}
		}
		report = averageRuns(reports);
		write = { ...summarizeWrites(writes), personas: personas.length };

		const file = path.join(OUT, `${finished[0]}.json`);
		writeFileSync(
			file,
			JSON.stringify({ report, reports, runs: done, write }, null, "\t")
		);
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
				runs,
				write,
			};
			writeFileSync(BASELINE, `${JSON.stringify(next, null, "\t")}\n`);
			print(`Recorded ${BASELINE}`);
		}
	}, RUN_TIMEOUT_MS * runs);

	afterAll(() => finish(target));

	it("answers every question through every reader", () => {
		const expected =
			personas.reduce((n, p) => n + p.questions.length, 0) * 2 * runs;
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
