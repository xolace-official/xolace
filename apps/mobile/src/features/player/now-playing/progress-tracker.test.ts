import { describe, expect, it } from "vitest";
import {
	type ProgressTick,
	type ProgressTracker,
	startProgress,
	tickProgress,
} from "./progress-tracker";

const tick = (over: Partial<ProgressTick>): ProgressTick => ({
	currentTime: 0,
	didJustFinish: false,
	durationSec: 600,
	family: "support",
	now: 0,
	playing: true,
	...over,
});

function run(ticks: Partial<ProgressTick>[], from = startProgress()) {
	let tracker: ProgressTracker = from;
	const writes: unknown[] = [];
	for (const t of ticks) {
		const next = tickProgress(tracker, tick(t));
		({ tracker } = next);
		if (next.write) {
			writes.push(next.write);
		}
	}
	return { tracker, writes };
}

describe("tickProgress", () => {
	it("writes on pause, once", () => {
		const { writes } = run([
			{ currentTime: 40, now: 0 },
			{ currentTime: 42, now: 2000, playing: false },
			{ currentTime: 42, now: 60_000, playing: false },
		]);
		expect(writes).toEqual([{ positionSec: 42 }]);
	});
});
