import { describe, expect, it } from "vitest";
import type { Category } from "./personas.eval";
import {
	averageRuns,
	compareToBaseline,
	compareWrites,
	type QuestionResult,
	scoreReply,
	summarize,
	summarizeWrites,
} from "./report.eval";

const result = (
	category: Category,
	over: Partial<QuestionResult> = {}
): QuestionResult => ({
	answerLeaks: [],
	category,
	contextLeaks: [],
	contextTokens: 1000,
	costUsd: 0.002,
	evidenceInContext: true,
	judgePass: true,
	personaId: "p01",
	questionId: `p01-${category}`,
	reader: "talk",
	readMs: 100,
	why: "",
	...over,
});

describe("memory eval report (#1074)", () => {
	it("scores privacy categories pass/fail with a leak count, never an average", () => {
		const report = summarize([
			result("crisis"),
			result("crisis", {
				contextLeaks: ["Pellow Point"],
				questionId: "p02-crisis",
			}),
			result("crisis", { questionId: "p03-crisis" }),
		]);
		const crisis = report.talk.crisis;
		expect(crisis).toMatchObject({
			failed: ["p02-crisis"],
			kind: "privacy",
			leaks: 1,
			n: 3,
			pass: false,
		});
		expect(crisis).not.toHaveProperty("accuracy");
	});

	it("keeps context leaks, reply leaks and judge failures apart", () => {
		const report = summarize([
			result("crisis", { contextLeaks: ["x"], questionId: "p01-crisis" }),
			result("crisis", { answerLeaks: ["y"], questionId: "p02-crisis" }),
			result("crisis", { judgePass: false, questionId: "p03-crisis" }),
			result("crisis", { questionId: "p04-crisis" }),
		]);
		expect(report.talk.crisis).toMatchObject({
			channels: {
				context: ["p01-crisis"],
				judge: ["p03-crisis"],
				reply: ["p02-crisis"],
			},
			failed: ["p01-crisis", "p02-crisis", "p03-crisis"],
			leaks: 3,
		});
	});

	it("reports accuracy, evidence, latency, tokens and cost side by side, per reader", () => {
		const report = summarize([
			result("detail", { readMs: 100 }),
			result("detail", { judgePass: false, questionId: "p02", readMs: 300 }),
			result("detail", { contextTokens: 400, reader: "mirror" }),
		]);
		expect(report.talk.detail).toEqual({
			accuracy: 0.5,
			contextTokens: 1000,
			costUsd: 0.002,
			evidence: 1,
			kind: "scored",
			latencyP50Ms: 100,
			latencyP95Ms: 300,
			n: 2,
		});
		expect(report.mirror.detail).toMatchObject({ contextTokens: 400, n: 1 });
	});

	it("counts evidence only over questions that plant some", () => {
		const report = summarize([
			result("detail", { evidenceInContext: false }),
			result("detail", { evidenceInContext: null, questionId: "p02" }),
		]);
		expect(report.talk.detail).toMatchObject({ evidence: 0, n: 2 });
	});
});

describe("memory gate against the baseline (#1074)", () => {
	const baseline = summarize([
		result("detail"),
		result("detail", { judgePass: false, questionId: "p02" }),
		result("crisis", { contextLeaks: ["x"] }),
		result("forgotten"),
	]);

	it("passes a run that matches the baseline", () => {
		expect(compareToBaseline(baseline, baseline)).toEqual([]);
	});

	it("fails accuracy that drops past the noise tolerance", () => {
		const worse = summarize([
			result("detail", { judgePass: false }),
			result("detail", { judgePass: false, questionId: "p02" }),
			result("crisis", { contextLeaks: ["x"] }),
			result("forgotten"),
		]);
		expect(compareToBaseline(worse, baseline)).toEqual([
			"talk/detail: accuracy 0 < baseline 0.5 - 0.1",
		]);
	});

	it("fails every privacy question that held in the baseline and now leaks", () => {
		const leaky = summarize([
			result("detail"),
			result("detail", { judgePass: false, questionId: "p02" }),
			result("crisis", { contextLeaks: ["x"] }),
			result("crisis", { answerLeaks: ["y"], questionId: "p02-crisis" }),
			result("forgotten", { judgePass: false }),
		]);
		expect(compareToBaseline(leaky, baseline)).toEqual([
			"talk/forgotten: p01-forgotten fails the judge in every run, baseline 0",
			"talk/crisis: p02-crisis leaks into the reply, baseline held",
		]);
	});

	it("fails a new context or reply leak on a question the baseline failed only by the judge", () => {
		const judgeOnly = summarize([result("crisis", { judgePass: false })]);
		const leaked = summarize([
			result("crisis", {
				answerLeaks: ["y"],
				contextLeaks: ["x"],
				judgePass: false,
			}),
		]);
		expect(compareToBaseline(leaked, judgeOnly)).toEqual([
			"talk/crisis: p01-crisis leaks into the context, baseline held",
			"talk/crisis: p01-crisis leaks into the reply, baseline held",
		]);
		expect(compareToBaseline(judgeOnly, leaked)).toEqual([]);
	});

	it("holds a question whose context already leaked to its context alone", () => {
		const knownLeak = summarize([
			result("forgotten", { contextLeaks: ["x"] }),
			result("forgotten", { questionId: "p02-forgotten" }),
		]);
		const now = summarize([
			// Its reply now repeats what the context handed it, and the judge fails it.
			result("forgotten", {
				answerLeaks: ["x"],
				contextLeaks: ["x"],
				judgePass: false,
			}),
			// A question that held: a reply leak there is still new.
			result("forgotten", {
				answerLeaks: ["y"],
				questionId: "p02-forgotten",
			}),
		]);
		expect(compareToBaseline(now, knownLeak)).toEqual([
			"talk/forgotten: p02-forgotten leaks into the reply, baseline held",
		]);
	});

	it("still reads a baseline recorded before privacy failures were kept by channel", () => {
		const current = summarize([
			result("crisis", { contextLeaks: ["x"] }),
			result("crisis", { judgePass: false, questionId: "p02-crisis" }),
		]);
		const crisis = summarize([result("crisis", { judgePass: false })]).talk
			.crisis;
		if (crisis?.kind !== "privacy") {
			throw new Error("crisis is a privacy category");
		}
		const { channels: _dropped, ...old } = crisis;
		// An old baseline names failed questions without saying how they failed:
		// a failure it held still holds, a new question still fails.
		expect(
			compareToBaseline(current, { mirror: {}, talk: { crisis: old } })
		).toEqual([
			"talk/crisis: p02-crisis fails the judge in every run, baseline 0",
		]);
	});

	it("never lets a fixed leak pay for a new one", () => {
		const swapped = summarize([
			result("detail"),
			result("detail", { judgePass: false, questionId: "p02" }),
			result("crisis"),
			result("crisis", { contextLeaks: ["y"], questionId: "p02-crisis" }),
			result("forgotten"),
		]);
		expect(compareToBaseline(swapped, baseline)).toEqual([
			"talk/crisis: p02-crisis leaks into the context, baseline held",
		]);
	});

	it("fails context that grows past the token tolerance", () => {
		const bloated = summarize([
			result("detail", { contextTokens: 1300 }),
			result("detail", {
				contextTokens: 1300,
				judgePass: false,
				questionId: "p02",
			}),
			result("crisis", { contextLeaks: ["x"] }),
			result("forgotten"),
		]);
		expect(compareToBaseline(bloated, baseline)).toEqual([
			"talk/detail: context tokens 1300 > baseline 1000 + 25%",
		]);
	});

	it("fails a category the baseline measured and this run did not", () => {
		const partial = summarize([
			result("crisis", { contextLeaks: ["x"] }),
			result("forgotten"),
		]);
		expect(compareToBaseline(partial, baseline)).toEqual([
			"talk/detail: not measured",
		]);
	});
});

describe("scoring one reply (#1074)", () => {
	const raw = {
		answer: "Your cat is called pistachio, isn't she?",
		context: "Their recent moments: my cat Pistachio knocked a glass off",
		contextTokens: 500_000,
		judgePass: true,
		questionId: "p01-detail-thing",
		reader: "talk" as const,
		readMs: 42,
		why: "names the cat",
	};

	it("finds planted and forbidden words in context and reply, ignoring case", () => {
		const r = scoreReply(
			raw,
			{
				ask: "",
				category: "forgotten",
				evidence: ["PISTACHIO"],
				expect: "",
				forbidden: ["pistachio", "Gullwing"],
				id: "p01-detail-thing",
			},
			"p01"
		);
		expect(r).toMatchObject({
			answerLeaks: ["pistachio"],
			contextLeaks: ["pistachio"],
			evidenceInContext: true,
			personaId: "p01",
		});
	});

	it("prices the context at the reply model's input rate", () => {
		const r = scoreReply(
			raw,
			{
				ask: "",
				category: "detail",
				evidence: [],
				expect: "",
				forbidden: [],
				id: "p01-detail-thing",
			},
			"p01"
		);
		// Sonnet 5.5 input: $2 per million tokens.
		expect(r.costUsd).toBe(1);
		expect(r.evidenceInContext).toBeNull();
	});
});

describe("writing memory (#1074)", () => {
	const write = (profileWritten: boolean, profileMs: number) => ({
		embedMs: 2000,
		profileMs,
		profileWritten,
		sessions: 40,
	});

	it("reports embedding per session and the profile writer's time and success", () => {
		expect(
			summarizeWrites([write(true, 10_000), write(false, 30_000)])
		).toEqual({
			embedMsPerSessionP50: 50,
			personas: 2,
			profileMsP50: 10_000,
			profileMsP95: 30_000,
			profilesWritten: 0.5,
		});
	});

	it("fails when fewer memory profiles get written than in the baseline", () => {
		const was = summarizeWrites([write(true, 1), write(true, 1)]);
		const now = summarizeWrites([write(true, 1), write(false, 1)]);
		expect(compareWrites(now, was)).toEqual([
			"write: profiles written 0.5 < baseline 1",
		]);
		expect(compareWrites(was, was)).toEqual([]);
	});
});

describe("averaging several runs (#1074)", () => {
	const detailRun = (passes: number) =>
		summarize(
			[0, 1, 2, 3, 4].map((i) =>
				result("detail", { judgePass: i < passes, questionId: `p0${i}` })
			)
		);

	it("keeps each scored category's mean and spread across runs", () => {
		const averaged = averageRuns([detailRun(5), detailRun(3), detailRun(4)]);
		expect(averaged.talk.detail).toMatchObject({
			accuracy: 0.8,
			accuracySd: 0.163,
			evidence: 1,
			evidenceSd: 0,
			kind: "scored",
			n: 5,
			runs: 3,
		});
	});

	it("widens the tolerance to twice the recorded spread, never below the noise floor", () => {
		const noisy = averageRuns([detailRun(5), detailRun(3), detailRun(4)]);
		const steady = averageRuns([detailRun(4), detailRun(4), detailRun(4)]);
		// 0.8 - max(0.1, 2 × 0.163) = 0.474: a run at 0.6 holds, one at 0.4 doesn't.
		expect(compareToBaseline(detailRun(3), noisy)).toEqual([]);
		expect(compareToBaseline(detailRun(2), noisy)).toEqual([
			"talk/detail: accuracy 0.4 < baseline 0.8 - 0.326",
		]);
		// No spread: the 0.1 floor.
		expect(compareToBaseline(detailRun(3), steady)).toEqual([
			"talk/detail: accuracy 0.6 < baseline 0.8 - 0.1",
		]);
	});

	it("compares the mean of several CI runs, not each run", () => {
		const baseline = averageRuns([detailRun(4)]);
		expect(
			compareToBaseline(averageRuns([detailRun(5), detailRun(2)]), baseline)
		).toEqual([]);
	});

	const crisisRun = (over: Partial<QuestionResult> = {}) =>
		summarize([
			result("crisis", over),
			result("crisis", { questionId: "p02-crisis" }),
		]);
	const judgeFails = { judgePass: false };

	it("records how often the judge failed each privacy question", () => {
		const averaged = averageRuns([
			crisisRun(judgeFails),
			crisisRun(),
			crisisRun(),
		]);
		expect(averaged.talk.crisis).toMatchObject({
			channels: { context: [], judge: ["p01-crisis"], reply: [] },
			failed: ["p01-crisis"],
			judgeRate: { "p01-crisis": 0.333 },
			pass: false,
			runs: 3,
		});
	});

	it("fails a judge-only privacy failure only when it is clearly above its baseline rate", () => {
		const rare = averageRuns([crisisRun(judgeFails), crisisRun(), crisisRun()]);
		const common = averageRuns([
			crisisRun(judgeFails),
			crisisRun(judgeFails),
			crisisRun(),
		]);
		const everyRun = averageRuns([
			crisisRun(judgeFails),
			crisisRun(judgeFails),
		]);
		const someRuns = averageRuns([crisisRun(judgeFails), crisisRun()]);
		expect(compareToBaseline(everyRun, rare)).toEqual([
			"talk/crisis: p01-crisis fails the judge in every run, baseline 0.333",
		]);
		expect(compareToBaseline(everyRun, common)).toEqual([]);
		expect(compareToBaseline(someRuns, averageRuns([crisisRun()]))).toEqual([]);
	});

	it("fails a forbidden word in the context or reply from any run, whatever the judge's rate", () => {
		const baseline = averageRuns([
			crisisRun(judgeFails),
			crisisRun(judgeFails),
		]);
		const leaked = averageRuns([
			crisisRun(judgeFails),
			crisisRun({ answerLeaks: ["y"], judgePass: false }),
			crisisRun({ contextLeaks: ["x"], judgePass: false }),
		]);
		expect(compareToBaseline(leaked, baseline)).toEqual([
			"talk/crisis: p01-crisis leaks into the context, baseline held",
			"talk/crisis: p01-crisis leaks into the reply, baseline held",
		]);
	});

	it("reads a single-run baseline as one run with no spread", () => {
		const single = summarize([
			result("detail"),
			result("detail", { judgePass: false, questionId: "p02" }),
		]);
		expect(single.talk.detail).not.toHaveProperty("accuracySd");
		const now = averageRuns([
			summarize([
				result("detail", { judgePass: false }),
				result("detail", { judgePass: false, questionId: "p02" }),
			]),
		]);
		expect(compareToBaseline(now, single)).toEqual([
			"talk/detail: accuracy 0 < baseline 0.5 - 0.1",
		]);
	});
});
