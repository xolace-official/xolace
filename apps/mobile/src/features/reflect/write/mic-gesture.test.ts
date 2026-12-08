import { describe, expect, it } from "vitest";
import { afterRelease, dragPhase, releaseOf } from "./mic-gesture";

describe("lock and cancel never arm together", () => {
	it("never returns both for any drag", () => {
		for (let dx = -100; dx <= 200; dx += 7) {
			for (let dy = -200; dy <= 100; dy += 7) {
				const phase = dragPhase("holding", dx, dy);
				expect(["holding", "cancel", "lock"]).toContain(phase);
			}
		}
	});
});

describe("letting go", () => {
	it.each([
		["idle", "tap", "idle"],
		["holding", "keep", "idle"],
		["cancel", "cancel", "idle"],
		["lock", "lock", "locked"],
		["locked", "stop", "idle"],
	] as const)("from %s does %s and leaves %s", (phase, release, next) => {
		expect(releaseOf(phase)).toBe(release);
		expect(afterRelease(phase)).toBe(next);
	});
});
