import { describe, expect, it } from "vitest";
import { freshEng, type PEng, step } from "./promise-scene";

const W = 390;
const CW = W * 0.55;
const FRAME = 16;

function promise(rm = false): PEng {
	const e = freshEng(CW, W, rm, -1);
	e.now = 1000;
	e.t0 = 1000;
	return e;
}

function run(e: PEng, ms: number) {
	for (let t = 0; t < ms; t += FRAME) {
		e.now += FRAME;
		step(e, FRAME);
	}
}

describe("the marquee", () => {
	it("stands still under Reduce Motion", () => {
		const e = promise(true);
		const from = e.off;
		run(e, 2000);
		expect(e.off).toBe(from);
	});
});
