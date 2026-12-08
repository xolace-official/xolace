import { describe, expect, it } from "vitest";
import {
	eyeMatrix,
	eyeVisible,
	planeMatrix,
	rootMatrix,
	sk,
	viewOf,
} from "./view";

const apply = (m: number[], x: number, y: number) => [
	m[0] * x + m[2] * y + m[4],
	m[1] * x + m[3] * y + m[5],
];
const flat = { dzdx: 0, dzdy: 0, x: 50, y: 50, z: 5 };

describe("view", () => {
	it("draws a head-on plane unmoved, whatever its depth", () => {
		const v = viewOf(0, 0);
		expect(v.facing).toBe(1);
		for (const z of [-8, 0, 8]) {
			const [x, y] = apply(planeMatrix(v, z, 50, 50), 30, 70);
			expect(x).toBeCloseTo(30);
			expect(y).toBeCloseTo(70);
		}
	});

	it("turns the plane about the pivot, front slices moving with the yaw", () => {
		const v = viewOf(0.3, 0);
		const [pivotX] = apply(planeMatrix(v, 0, 50, 50), 50, 50);
		expect(pivotX).toBeCloseTo(50);
		const [front] = apply(planeMatrix(v, 5, 50, 50), 50, 50);
		const [back] = apply(planeMatrix(v, -5, 50, 50), 50, 50);
		expect(front).toBeGreaterThan(back);
	});

	it("hides an eye once its plane turns away", () => {
		expect(eyeVisible(viewOf(0, 0), flat)).toBe(true);
		expect(eyeVisible(viewOf(Math.PI, 0), flat)).toBe(false);
	});

	it("matches the plane at the eye's depth for a flat eye", () => {
		const v = viewOf(0.4, 0.1);
		expect(eyeMatrix(v, flat, 50, 50)).toEqual(planeMatrix(v, 5, 50, 50));
	});

	it("keeps the base still when the body rolls and squashes", () => {
		const m = rootMatrix(0, 12, 1.1, 0.9, 50, 90);
		const [x, y] = apply(m, 50, 90);
		expect(x).toBeCloseTo(50);
		expect(y).toBeCloseTo(90);
	});

	it("turns an SVG matrix into Skia's row-major 3x3", () => {
		expect(sk([1, 2, 3, 4, 5, 6])).toEqual([1, 3, 5, 2, 4, 6, 0, 0, 1]);
	});
});
