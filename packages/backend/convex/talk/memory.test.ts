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
});
