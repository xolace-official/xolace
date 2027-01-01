import { describe, expect, it } from "vitest";
import { CONTROLS_BOTTOM, stageFor } from "./first-run-layout";

describe("stageFor", () => {
	it.each([
		["iPhone SE", 375, 667, 20, 0],
		["iPhone 13 mini", 375, 812, 50, 34],
		["iPhone 17 Pro Max", 440, 956, 62, 34],
		["a small Android phone with a button bar", 360, 740, 24, 48],
		["the folded iPhone Duo", 466, 680, 24, 21],
	])("keeps the last control on %s", (_, width, height, top, bottom) => {
		const s = stageFor(width, height, { bottom, top });
		const lastControl = (s.dy + CONTROLS_BOTTOM) * s.s;
		expect(lastControl).toBeLessThanOrEqual(height - bottom + 0.01);
		expect(s.W * s.s).toBeCloseTo(width);
		expect(s.H * s.s).toBeCloseTo(height);
	});
});
