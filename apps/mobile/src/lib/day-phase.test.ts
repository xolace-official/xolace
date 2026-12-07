import { describe, expect, it } from "vitest";
import { nextWakeHour, phaseForHour, todayPhase } from "@/lib/day-phase";

describe("phaseForHour (dawn 4–9, day 9–17, evening 17–22, late 22–4)", () => {
	it.each([
		[3, "late"],
		[17, "evening"],
	] as const)("hour %i is %s", (hour, phase) => {
		expect(phaseForHour(hour)).toBe(phase);
	});
});

describe("todayPhase", () => {
	it("is late whenever night mode has the night", () => {
		expect(todayPhase(23, true)).toBe("late");
	});
});

describe("nextWakeHour", () => {
	it("wakes at noon, when Today's header turns to afternoon", () => {
		expect(nextWakeHour(9)).toBe(12);
		expect(nextWakeHour(10)).toBe(12);
		expect(nextWakeHour(12)).toBe(17);
	});
});
