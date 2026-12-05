/**
 * Which plays and finishes count, and which is the first. Failure modes: a
 * pause and resume counts as a new play; a replay after the end isn't
 * counted; on a loop (playing never stops) the next lap's start isn't
 * counted, so every later finish still reports itself as the first.
 */
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useListenMarks } from "./use-listen-marks";

type Heard = { didJustFinish: boolean; isPlaying: boolean; laps: number };

const AT_REST: Heard = { didJustFinish: false, isPlaying: false, laps: 0 };

function listen() {
	const played = vi.fn<(first: boolean) => void>();
	const finished = vi.fn<(first: boolean) => void>();
	const hook = renderHook(
		(heard: Heard) => useListenMarks(heard, { finished, played }),
		AT_REST
	);
	return { finished, hear: hook.rerender, played };
}

describe("useListenMarks", () => {
	it("counts a play once, through a pause and resume", () => {
		const { hear, played } = listen();
		hear({ ...AT_REST, isPlaying: true });
		hear({ ...AT_REST, isPlaying: false });
		hear({ ...AT_REST, isPlaying: true });
		expect(played.mock.calls).toEqual([[true]]);
	});

	it("counts a replay after the end as a later play", () => {
		const { finished, hear, played } = listen();
		hear({ ...AT_REST, isPlaying: true });
		hear({ ...AT_REST, didJustFinish: true });
		hear(AT_REST);
		hear({ ...AT_REST, isPlaying: true });
		hear({ ...AT_REST, didJustFinish: true });
		expect(played.mock.calls).toEqual([[true], [false]]);
		expect(finished.mock.calls).toEqual([[true], [false]]);
	});

	it("counts each lap of a loop as a play and a finish, only the first as first", () => {
		const { finished, hear, played } = listen();
		hear({ ...AT_REST, isPlaying: true });
		hear({ ...AT_REST, isPlaying: true, laps: 1 });
		hear({ ...AT_REST, isPlaying: true, laps: 2 });
		expect(played.mock.calls).toEqual([[true], [false], [false]]);
		expect(finished.mock.calls).toEqual([[true], [false]]);
	});

	it("waits for the next start when a lap ends paused", () => {
		const { finished, hear, played } = listen();
		hear({ ...AT_REST, isPlaying: true });
		hear({ ...AT_REST, laps: 1 });
		expect(played.mock.calls).toEqual([[true]]);
		hear({ ...AT_REST, isPlaying: true, laps: 1 });
		expect(played.mock.calls).toEqual([[true], [false]]);
		expect(finished.mock.calls).toEqual([[true]]);
	});
});
