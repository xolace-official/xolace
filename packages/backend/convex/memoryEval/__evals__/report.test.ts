import { describe, expect, it } from "vitest";
import type { Category } from "./personas.eval";
import {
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
			"talk/forgotten: p01-forgotten leaks, baseline held",
			"talk/crisis: p02-crisis leaks, baseline held",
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
			"talk/crisis: p02-crisis leaks, baseline held",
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
