import { describe, expect, it } from "vitest";
import {
	canChoose,
	canTap,
	HOLD_REST,
	type HoldEvent,
	holdNext,
} from "./hero-model";

const run = (events: HoldEvent[]) => events.reduce(holdNext, HOLD_REST);

describe("the hold", () => {
	it("opens the doors after a still hold", () => {
		const s = run([{ type: "in", x: 100, y: 100 }]);
		expect(s.phase).toBe("holding");
		expect(canChoose(s)).toBe(true);
		expect(holdNext(s, { type: "choose" }).phase).toBe("chosen");
	});

	it("drains on a drift past the slop, and opens neither the doors nor Reflect", () => {
		const s = run([
			{ type: "in", x: 100, y: 100 },
			{ type: "move", x: 100, y: 112 },
		]);
		expect(s.phase).toBe("drifted");
		expect(canChoose(s)).toBe(false);
		expect(canTap(s)).toBe(false);
		expect(holdNext(s, { type: "choose" }).phase).toBe("drifted");
		expect(canTap(holdNext(s, { type: "out" }))).toBe(false);
	});

	it("lets a tap through after a still press", () => {
		expect(canTap(run([{ type: "in", x: 1, y: 1 }, { type: "out" }]))).toBe(
			true
		);
	});

	it("lets VoiceOver's action open the doors after a finger drifted", () => {
		const drifted = run([
			{ type: "in", x: 100, y: 100 },
			{ type: "move", x: 100, y: 130 },
			{ type: "out" },
		]);
		expect(drifted.phase).toBe("drifted");
		expect(holdNext(drifted, { a11y: true, type: "choose" }).phase).toBe(
			"chosen"
		);
		expect(holdNext(drifted, { type: "choose" }).phase).toBe("drifted");
	});
});
