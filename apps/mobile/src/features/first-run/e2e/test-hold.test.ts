import { describe, expect, it, vi } from "vitest";
import { createTestHold } from "./test-hold";

const setUp = () => {
	const state = { accountPending: false, seatHeld: false };
	const hold = createTestHold({
		setAccountPending: (pending) => {
			state.accountPending = pending;
		},
		setSeatHeld: (held) => {
			state.seatHeld = held;
		},
	});
	return { hold, state };
};

describe("createTestHold", () => {
	it("holds the seat and pauses account reads with no deadline", () => {
		vi.useFakeTimers();
		const { hold, state } = setUp();
		hold.begin();
		vi.advanceTimersByTime(60_000);
		expect(state).toEqual({ accountPending: true, seatHeld: true });
		vi.useRealTimers();
	});

	it("resumes account reads once the account settles, still holding the seat", () => {
		const { hold, state } = setUp();
		hold.begin();
		hold.accountSettled();
		expect(state).toEqual({ accountPending: false, seatHeld: true });
		hold.release();
		expect(state).toEqual({ accountPending: false, seatHeld: false });
	});

	it("lets go of both when an attempt fails before the account settles", () => {
		const { hold, state } = setUp();
		hold.begin();
		hold.release();
		expect(state).toEqual({ accountPending: false, seatHeld: false });
	});

	it("does nothing once disposed", () => {
		const { hold, state } = setUp();
		hold.dispose();
		hold.begin();
		expect(state).toEqual({ accountPending: false, seatHeld: false });
	});
});
