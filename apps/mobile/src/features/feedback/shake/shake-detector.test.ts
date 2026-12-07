import { describe, expect, it } from "vitest";
import { createShakeDetector, type Sample } from "./shake-detector";

const DT = 25;
const T0 = 1_700_000_000_000;

const noise = (n: number) => (Math.sin(n * 12.9898) * 43_758.5453) % 1;

type Trace = (Sample & { t: number })[];

function build(ms: number, fn: (s: number, i: number) => Sample): Trace {
	const out: Trace = [];
	for (let i = 0, t = 0; t < ms; i++, t += DT) {
		out.push({ t, ...fn(t / 1000, i) });
	}
	return out;
}

const walking = build(4000, (s) => ({
	x: 0.2 * Math.sin(2 * Math.PI * 2 * s + 1),
	y: -1 + 0.45 * Math.sin(2 * Math.PI * 2 * s),
	z: 0.25 * Math.sin(2 * Math.PI * 4 * s),
}));

const pocket = build(2000, (s, i) => ({
	x: 0.5 * Math.sin(2 * Math.PI * 3 * s) + 0.1 * noise(i),
	y: -0.9 + 0.5 * Math.sin(2 * Math.PI * 2.3 * s),
	z: -0.4 + 0.4 * Math.sin(2 * Math.PI * 5 * s),
}));

const shake = build(1600, (s) => {
	const a = s < 1.2 ? 3 : 0;
	const w = Math.sin(2 * Math.PI * 4 * s);
	return { x: a * w, y: -1, z: 0.3 * a * w };
});

function countFires(trace: Trace) {
	const detect = createShakeDetector();
	return trace.filter((s) => detect(s, T0 + s.t)).length;
}

describe("createShakeDetector", () => {
	it.each([
		["carried while walking", walking],
		["jostling in a pocket", pocket],
	])("does not fire when %s", (_name, trace) => {
		expect(countFires(trace)).toBe(0);
	});

	it("fires on a deliberate shake", () => {
		expect(countFires(shake)).toBe(1);
	});
});
