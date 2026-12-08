import { describe, expect, it } from "vitest";
import { arrivalOf, BURN_AT, type BurnTrail, END, planBurn } from "./burn";
import { sampleLeg } from "./leg-samples";
import { trailPoints } from "./trail-points";

const points = trailPoints(4);
const trail: BurnTrail = {
	flame: points.flame,
	runs: points.legs.map((leg, j) =>
		sampleLeg(leg, points.stops[j] ?? leg[0], points.stops[j + 1] ?? null)
	),
	stops: points.stops,
};

describe("planBurn", () => {
	it("rides on into the fire when nothing is left waiting", () => {
		const b = planBurn(trail, 1, 0, true);
		expect(b.end).toBe(END.catch);
		expect(b.ride).toEqual([2, 3]);
		expect(arrivalOf(b)).toBeGreaterThan(BURN_AT + b.d);
	});

	it("lands the last stop's spark in the fire without catching", () => {
		expect(planBurn(trail, 3, 0, false).end).toBe(END.fire);
	});
});
