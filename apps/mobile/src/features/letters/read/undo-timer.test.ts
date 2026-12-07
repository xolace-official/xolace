import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Undo } from "../letters-model";
import { createUndoTimer } from "./undo-timer";

const MS = 5000;

const setup = () => {
	const shown: (Undo | null)[] = [];
	const timer = createUndoTimer(MS, (k) => shown.push(k));
	const commit = vi.fn();
	const after = vi.fn();
	return { after, commit, shown, timer };
};

describe("createUndoTimer", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("commits nothing once Undo cancels it", () => {
		const { timer, commit, after, shown } = setup();
		timer.begin("ack", { after, commit });
		vi.advanceTimersByTime(MS / 2);
		timer.cancel();
		vi.advanceTimersByTime(MS);
		timer.leave();
		expect(commit).not.toHaveBeenCalled();
		expect(after).not.toHaveBeenCalled();
		expect(shown).toEqual(["ack", null]);
	});

	it("keeps Hide showing once it commits, so the letter doesn't drift back in (R1)", () => {
		const { timer, commit, after, shown } = setup();
		timer.begin("hide", { after, commit, hold: true });
		vi.advanceTimersByTime(MS);
		expect(commit).toHaveBeenCalledOnce();
		expect(after).toHaveBeenCalledOnce();
		expect(shown).toEqual(["hide"]);
		timer.leave();
		expect(commit).toHaveBeenCalledOnce();
	});
});
