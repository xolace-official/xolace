import { describe, expect, it } from "vitest";
import { renderMemory } from "./memory";

const NEVER_A_FEELING_OR_A_MOOD = /never a feeling or a mood/;
const CORRECTED_FACT_FROM_THEN_ON = /corrected fact from then on/;
const NEVER_CLAIMS_TO_FORGET = /never say you have forgotten it or will/;

const now = Date.UTC(2026, 9, 20);

describe("renderMemory", () => {
	it("knows nothing of them with memory off", () => {
		const off = renderMemory(
			{
				intake: null,
				memoryOn: false,
				moments: [],
				profile: "Recurring themes: work",
			},
			now
		);
		expect(off).not.toContain("Recurring themes");
	});

	it("takes a correction of what it knows in with one quiet line, facts only (#1082)", () => {
		const on = renderMemory(
			{ intake: null, memoryOn: true, moments: [], profile: null },
			now
		);
		expect(on).toContain("one quiet line");
		expect(on).toMatch(NEVER_A_FEELING_OR_A_MOOD);
		expect(on).toMatch(CORRECTED_FACT_FROM_THEN_ON);
	});

	it("never claims to forget, and points to the screen that can", () => {
		const on = renderMemory(
			{ intake: null, memoryOn: true, moments: [], profile: null },
			now
		);
		expect(on).toMatch(NEVER_CLAIMS_TO_FORGET);
		expect(on).toContain("What Xolace remembers");
	});

	it("asks for no correction with memory off: there is nothing to correct", () => {
		const off = renderMemory(
			{ intake: null, memoryOn: false, moments: [], profile: null },
			now
		);
		expect(off).not.toContain("one quiet line");
	});
});
