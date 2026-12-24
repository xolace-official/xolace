import { describe, expect, it } from "vitest";
import { JUDGE_TRIES, noVerdict, parseVerdict, recalled } from "./run";

const TALK_RECALL_FAILED = /talk recall failed for p07-detail-person/;

describe("memory eval reads (#1074)", () => {
	it("fails the measurement when recall never ran, naming the reader and question", () => {
		expect(() =>
			recalled({ failed: true, matches: [] }, "talk", "p07-detail-person")
		).toThrow(TALK_RECALL_FAILED);
	});
});

describe("memory eval judge verdicts (#1074)", () => {
	it("finds no verdict in an empty, cut-off or unrelated reply, rather than throwing", () => {
		expect(parseVerdict("")).toBeNull();
		expect(parseVerdict('{"pass": true, "why": "names')).toBeNull();
		expect(parseVerdict('{"verdict": "yes"}')).toBeNull();
		expect(parseVerdict("I can't grade this.")).toBeNull();
	});

	it("scores a question the judge never graded as a failure that says why", () => {
		const verdict = noVerdict("refusal", "");
		expect(verdict.pass).toBe(false);
		expect(verdict.why).toContain(`${JUDGE_TRIES} tries`);
		expect(verdict.why).toContain("stop_reason refusal");
		expect(verdict.why).toContain("(empty reply)");
	});
});
