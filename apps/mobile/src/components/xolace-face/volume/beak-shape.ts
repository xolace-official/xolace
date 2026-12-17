// The owl's beak in face units: a rounded top under the eyes and a point below. Kept apart from
// the painter so the tests can check where it sits without Skia.
import type { Point } from "./built-volume";

const DROP = 6;
const WIDTH = 5;
const LENGTH = 8;
const LIP = 1.5;
const POINT_PULL = 0.35;
const POINT_AT = 0.7;

export interface BeakShape {
	half: number;
	lip: number;
	pull: number;
	/** The y of the quadratic controls on the way to the tip. */
	shoulder: number;
	/** Its tip. */
	tip: number;
	/** Where the beak's top edge starts, under the eyes' midpoint. */
	top: number;
	x: number;
}

export function beakShape(centers: [Point, Point]): BeakShape {
	"worklet";
	const [[ax, ay], [bx, by]] = centers;
	const top = (ay + by) / 2 + DROP;
	return {
		half: WIDTH / 2,
		lip: LIP,
		pull: WIDTH * POINT_PULL,
		shoulder: top + LENGTH * POINT_AT,
		tip: top + LENGTH,
		top,
		x: (ax + bx) / 2,
	};
}
