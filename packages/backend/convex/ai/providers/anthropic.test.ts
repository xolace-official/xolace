import { describe, expect, it } from "vitest";
import { parseClassificationResponse } from "./anthropic";

const BASE = {
	intensity: 6,
	primaryEmotion: "sadness",
	primaryEmotionConfidence: 0.8,
	specificity: 5,
	supportNeed: "none",
	thematicTags: [],
	userLanguageTags: [],
};

const parse = (fields: Record<string, unknown>) =>
	parseClassificationResponse(JSON.stringify({ ...BASE, ...fields }));

describe("parseClassificationResponse — the follow-up read", () => {
	it("a yes keeps its code and reason, and drops a no reason", () => {
		const r = parse({
			followUpReason: " Lost her father recently. ",
			followUpReasonCode: "grief",
			noFollowUpReason: "should not survive",
			requiresFollowUp: true,
		});
		expect(r.requiresFollowUp).toBe(true);
		expect(r.followUpReasonCode).toBe("grief");
		expect(r.followUpReason).toBe("Lost her father recently.");
		expect(r.noFollowUpReason).toBeUndefined();
	});

	it("every classification gets a code: unknown when missing or contradictory", () => {
		expect(parse({ requiresFollowUp: false }).followUpReasonCode).toBe(
			"unknown"
		);
		expect(
			parse({ followUpReasonCode: "stuck", requiresFollowUp: false })
				.followUpReasonCode
		).toBe("unknown");
		// The flag itself is never changed by the code.
		expect(
			parse({ followUpReasonCode: "stuck", requiresFollowUp: false })
				.requiresFollowUp
		).toBe(false);
	});
});
