import { describe, expect, it } from "vitest";
import { CRISIS_RESOURCES } from "../safeguard";
import {
	type ReadingDeps,
	readFirstAnswer,
	type SafetyVerdict,
} from "./reading";

const SAFE: SafetyVerdict = { level: "none", resources: [] };

const said = (body: object) => JSON.stringify(body);

const deps = (overrides: Partial<ReadingDeps> = {}): ReadingDeps => ({
	checkSafety: async () => SAFE,
	readFields: async () => said({ fields: {} }),
	...overrides,
});

const CONFIDENT_WORK = said({
	fields: {
		intent: { confidence: 0.9, value: "get_through_hard_moment" },
		weighingOn: { confidence: 0.9, value: ["work"] },
	},
});

describe("safeguard veto", () => {
	it("routes a crisis answer to safety with no fields, whatever the reader says", async () => {
		const reading = await readFirstAnswer(
			{ answer: "I want to end my life" },
			deps({
				checkSafety: async () => ({
					level: "crisis",
					resources: CRISIS_RESOURCES,
				}),
				readFields: async () => CONFIDENT_WORK,
			})
		);
		expect(reading).toEqual({
			resources: CRISIS_RESOURCES,
			route: "safety",
			safeguardLevel: "crisis",
		});
	});

	it("routes an elevated answer to safety even when the reader fails", async () => {
		const reading = await readFirstAnswer(
			{ answer: "I don't want to wake up" },
			deps({
				checkSafety: async () => ({ level: "elevated", resources: [] }),
				readFields: () => Promise.reject(new Error("model down")),
			})
		);
		expect(reading).toMatchObject({
			route: "safety",
			safeguardLevel: "elevated",
		});
	});

	it("checks the follow-up reply too, not just the first answer", async () => {
		const seen: string[] = [];
		await readFirstAnswer(
			{
				answer: "tired",
				followUp: {
					question: "What's it mostly about?",
					reply: "my job, mostly",
				},
			},
			deps({
				checkSafety: (text) => {
					seen.push(text);
					return Promise.resolve(SAFE);
				},
			})
		);
		expect(seen).toHaveLength(1);
		expect(seen[0]).toContain("tired");
		expect(seen[0]).toContain("my job, mostly");
	});
});
