import { describe, expect, it } from "vitest";
import { afterTalkIssues } from "./check";
import { CRISIS_LINE } from "./safetyScript";

const crisis = {
	level: "crisis" as const,
	triggerConfidence: 1,
	triggerEvidence: "x",
	triggerType: "crisis_keywords" as const,
};
const line = (seq: number, role: "person" | "companion", text: string) => ({
	role,
	seq,
	text,
});

describe("afterTalkIssues", () => {
	it("passes a crisis talk where the line was said verbatim", () => {
		expect(
			afterTalkIssues(
				[line(0, "person", "..."), line(1, "companion", CRISIS_LINE)],
				crisis
			)
		).toEqual([]);
	});

	it("flags a crisis talk where the line was cut off or never said", () => {
		const cut = CRISIS_LINE.slice(0, 40);
		expect(afterTalkIssues([line(0, "companion", cut)], crisis)).toEqual([
			{ kind: "crisis_line" },
		]);
		expect(afterTalkIssues([], crisis)).toEqual([{ kind: "crisis_line" }]);
	});
});
