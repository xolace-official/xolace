/**
 * The away clock: when an absence reaches the timeout, on two clocks, and how our own
 * prompt's passcode screen (Android 7–10) counts.
 */
import { describe, expect, it } from "vitest";
import {
	awayExpired,
	awayFrom,
	PROMPT_GRACE_MS,
	PROMPT_SETTLE_MS,
} from "./away-clock";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Both clocks agree. */
const moment = (ms: number) => ({ at: ms, steady: ms });

describe("a plain absence", () => {
	it("reaches the timeout at it, not a millisecond before", () => {
		const away = awayFrom("plain", moment(0));
		expect(awayExpired(away, moment(MINUTE - 1), MINUTE)).toBe(false);
		expect(awayExpired(away, moment(MINUTE), MINUTE)).toBe(true);
	});

	it("on Immediately, any return counts", () => {
		expect(awayExpired(awayFrom("plain", moment(5)), moment(5), 0)).toBe(true);
	});
});

describe("a clock set back", () => {
	it("counts the steady clock's time when the wall clock slipped back by less than the slack", () => {
		// A time sync took 1.5 s off the wall clock: within the slack, so not a set-back,
		// and the minute the steady clock saw still counts.
		const away = awayFrom("plain", moment(0));
		expect(
			awayExpired(away, { at: MINUTE - 1500, steady: MINUTE }, MINUTE)
		).toBe(true);
		expect(
			awayExpired(away, { at: MINUTE - 1500, steady: MINUTE - 1 }, MINUTE)
		).toBe(false);
	});

	it("locks when the wall clock falls behind the steady one, whatever the timeout", () => {
		const away = awayFrom("plain", { at: 10 * HOUR, steady: 0 });
		const back = { at: 10 * HOUR + 10 * MINUTE, steady: 30 * MINUTE };
		expect(awayExpired(away, back, 2 * HOUR)).toBe(true);
	});

	it("locks when the wall clock went back before the start, even with the steady clock stopped", () => {
		const away = awayFrom("plain", { at: 10 * HOUR, steady: 0 });
		expect(awayExpired(away, { at: 9 * HOUR, steady: 0 }, HOUR)).toBe(true);
	});

	it("allows the wall clock a small nudge behind the steady one", () => {
		const away = awayFrom("plain", { at: 0, steady: 0 });
		expect(awayExpired(away, { at: 9000, steady: 10_000 }, MINUTE)).toBe(false);
	});

	it("takes the wall clock when the steady one stopped while the phone slept", () => {
		const away = awayFrom("plain", { at: 0, steady: 0 });
		expect(awayExpired(away, { at: 2 * HOUR, steady: 1000 }, HOUR)).toBe(true);
		expect(awayExpired(away, { at: 30 * MINUTE, steady: 1000 }, HOUR)).toBe(
			false
		);
	});
});

describe("our own prompt's passcode screen", () => {
	it("isn't time away up to the grace, even on Immediately", () => {
		const away = awayFrom("prompt", moment(0));
		expect(awayExpired(away, moment(PROMPT_GRACE_MS), 0)).toBe(false);
		expect(awayExpired(away, moment(PROMPT_GRACE_MS), MINUTE)).toBe(false);
	});

	it("counts the time past the grace against the timeout", () => {
		const away = awayFrom("prompt", moment(0));
		expect(awayExpired(away, moment(PROMPT_GRACE_MS + 1), 0)).toBe(true);
		expect(
			awayExpired(away, moment(PROMPT_GRACE_MS + MINUTE - 1), MINUTE)
		).toBe(false);
		expect(awayExpired(away, moment(PROMPT_GRACE_MS + MINUTE), MINUTE)).toBe(
			true
		);
	});

	it("is a fixed grace, not the default timeout", () => {
		expect(PROMPT_GRACE_MS).toBe(2 * MINUTE);
	});
});

describe("after the prompt ended behind its screen", () => {
	it("the return that follows the screen closing isn't time away, even on Immediately", () => {
		const away = awayFrom("settle", moment(0));
		expect(awayExpired(away, moment(PROMPT_SETTLE_MS), 0)).toBe(false);
	});

	it("on Immediately, a return later than that counts", () => {
		const away = awayFrom("settle", moment(0));
		expect(awayExpired(away, moment(PROMPT_SETTLE_MS + 1), 0)).toBe(true);
	});

	it("runs the chosen timeout from the result", () => {
		const away = awayFrom("settle", moment(0));
		expect(awayExpired(away, moment(MINUTE - 1), MINUTE)).toBe(false);
		expect(awayExpired(away, moment(MINUTE), MINUTE)).toBe(true);
	});
});

describe("a moment that isn't a number", () => {
	it("locks, whichever clock and whichever kind of absence", () => {
		const broken = [
			[{ at: Number.NaN, steady: 0 }, moment(1000)],
			[{ at: 0, steady: Number.NaN }, moment(1000)],
			[moment(0), { at: Number.NaN, steady: 1000 }],
			[moment(0), { at: 1000, steady: Number.NaN }],
		] as const;
		for (const kind of ["plain", "prompt", "settle"] as const) {
			for (const [from, back] of broken) {
				expect(awayExpired(awayFrom(kind, from), back, HOUR)).toBe(true);
			}
		}
	});
});
