import { describe, expect, it } from "vitest";
import { renderMemory } from "./memory";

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
		expect(on).toMatch(/never a feeling or a mood/);
		expect(on).toMatch(/corrected fact from then on/);
	});

	it("asks for no correction with memory off: there is nothing to correct", () => {
		const off = renderMemory(
			{ intake: null, memoryOn: false, moments: [], profile: null },
			now
		);
		expect(off).not.toContain("one quiet line");
	});
});
