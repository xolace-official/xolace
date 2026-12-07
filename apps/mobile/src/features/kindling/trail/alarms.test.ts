import { describe, expect, it } from "vitest";
import { type Alarm, dueAt, withoutLeg } from "./alarms";
import { arrivalOf, lifeOf, planBurn } from "./burn";

const noop = () => undefined;
const at = (t: number, leg?: number): Alarm => ({ at: t, leg, ring: noop });

describe("alarms on the trail clock", () => {
	const land = at(2.1, 1);
	const drop = at(3.1, 1);

	it("a clock stopped while away (blur, background) rings nothing, however long the wall clock runs", () => {
		const once = dueAt([land, drop], 1.9);
		const again = dueAt(once.rest, 1.9);
		expect(again.due).toEqual([]);
		expect(again.rest).toEqual([land, drop]);
	});
});

describe("a refused tend mid-burn takes back what it still had to do", () => {
	const t = {
		flame: [0, 0] as const,
		runs: [],
		stops: [],
	};
	const two = planBurn(t, 2, 0, false);
	const three = planBurn(t, 3, 0.3, true);

	it("its arrival (and so the fire's catch) and its drop go; the embers' end stays", () => {
		const embers = at(9);
		const list = [
			at(arrivalOf(two), 2),
			at(arrivalOf(three), 3),
			at(lifeOf(three), 3),
			embers,
		];
		expect(withoutLeg(list, 3).map((a) => a.leg)).toEqual([2, undefined]);
	});
});
