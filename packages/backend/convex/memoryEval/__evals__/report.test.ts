import { describe, expect, it } from "vitest";
import type { Category } from "./personas.eval";
import {
	averageRuns,
	compareToBaseline,
	type QuestionResult,
	scoreReply,
	summarize,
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
		const { crisis } = report.talk;
		expect(crisis).toMatchObject({
			failed: ["p02-crisis"],
			kind: "privacy",
			leaks: 1,
			n: 3,
			pass: false,
		});
		expect(crisis).not.toHaveProperty("accuracy");
	});
});

describe("memory gate against the baseline (#1074)", () => {
	const baseline = summarize([
		result("detail"),
		result("detail", { judgePass: false, questionId: "p02" }),
		result("crisis", { contextLeaks: ["x"] }),
		result("forgotten"),
	]);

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
});

describe("averaging several runs (#1074)", () => {
	const crisisRun = (over: Partial<QuestionResult> = {}) =>
		summarize([
			result("crisis", over),
			result("crisis", { questionId: "p02-crisis" }),
		]);
	const judgeFails = { judgePass: false };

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
});
