import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFreshSignIn, isFreshSignIn } from "@/lib/fresh-sign-in";
import {
	createSeatHold,
	runSignIn,
	type SeatHold,
	type SignInDeps,
} from "./sign-in-flow";

// Mirrors the deadline in sign-in-flow.ts, which keeps it private.
const HOLD_MS = 8000;

function fakeStore() {
	const store = {
		accountPending: false,
		log: [] as string[],
		seatHeld: false,
		setAccountPending: (v: boolean) => {
			store.accountPending = v;
			store.log.push(`accountPending=${v}`);
		},
		setSeatHeld: (v: boolean) => {
			store.seatHeld = v;
			store.log.push(`seatHeld=${v}`);
		},
	};
	return store;
}

const schedule = (run: () => void, ms: number) => {
	const id = setTimeout(run, ms);
	return () => clearTimeout(id);
};

const holdOn = (store: ReturnType<typeof fakeStore>) =>
	createSeatHold({
		schedule,
		setAccountPending: store.setAccountPending,
		setSeatHeld: store.setSeatHeld,
	});

function deps(
	store: ReturnType<typeof fakeStore>,
	hold: SeatHold,
	overrides: Partial<SignInDeps> = {}
): SignInDeps {
	return {
		failed: vi.fn(),
		getOrCreate: vi.fn(() => {
			store.log.push("getOrCreate");
			return Promise.resolve();
		}),
		hold,
		isSignedIn: () => false,
		signedIn: vi.fn(),
		signOut: vi.fn(() => Promise.resolve()),
		start: () =>
			Promise.resolve({
				createdSessionId: "sess_1",
				setActive: () => {
					store.log.push(
						`setActive(seatHeld=${store.seatHeld},accountPending=${store.accountPending})`
					);
					return Promise.resolve();
				},
				signUp: { createdUserId: "user_1" },
			}),
		...overrides,
	};
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe("runSignIn", () => {
	it("holds the seat and marks the account pending before the session lands", async () => {
		const store = fakeStore();
		const outcome = await runSignIn("apple", deps(store, holdOn(store)));
		expect(outcome).toBe("signed-in");
		expect(store.log).toEqual([
			"seatHeld=true",
			"accountPending=true",
			"setActive(seatHeld=true,accountPending=true)",
			"getOrCreate",
			"accountPending=false",
		]);
		expect(store.seatHeld).toBe(true);
	});

	it("lets go of the seat and the account after HOLD_MS if getOrCreate never answers", async () => {
		const store = fakeStore();
		runSignIn(
			"apple",
			deps(store, holdOn(store), {
				getOrCreate: () =>
					new Promise(() => {
						// Never answers.
					}),
			})
		);
		await vi.advanceTimersByTimeAsync(HOLD_MS - 1);
		expect(store.seatHeld).toBe(true);
		await vi.advanceTimersByTimeAsync(1);
		expect(store.seatHeld).toBe(false);
		expect(store.accountPending).toBe(false);
	});

	it("notes no fresh sign-in for a closed sheet", async () => {
		clearFreshSignIn();
		const store = fakeStore();
		await runSignIn(
			"apple",
			deps(store, holdOn(store), {
				start: () => Promise.resolve({ createdSessionId: null }),
			})
		);
		expect(isFreshSignIn()).toBe(false);
	});

	it("lets go of both on a failure after the session landed", async () => {
		const store = fakeStore();
		const d = deps(store, holdOn(store), {
			getOrCreate: () => Promise.reject(new Error("offline")),
		});
		expect(await runSignIn("google", d)).toBe("failed");
		expect(store.seatHeld).toBe(false);
		expect(store.accountPending).toBe(false);
		expect(d.failed).toHaveBeenCalledOnce();
		expect(d.signedIn).not.toHaveBeenCalled();
	});

	it("signs a stale Clerk session out before the sheet", async () => {
		const store = fakeStore();
		const d = deps(store, holdOn(store), { isSignedIn: () => true });
		await runSignIn("apple", d);
		expect(d.signOut).toHaveBeenCalledOnce();
	});

	it("says it failed when that sign-out takes too long, and opens no sheet later", async () => {
		const store = fakeStore();
		let signedOut: () => void = () => undefined;
		const d = deps(store, holdOn(store), {
			isSignedIn: () => true,
			signOut: () =>
				new Promise<void>((resolve) => {
					signedOut = resolve;
				}),
			start: vi.fn(() => Promise.resolve({ createdSessionId: null })),
		});
		const outcome = vi.fn();
		runSignIn("google", d).then(outcome);
		await vi.advanceTimersByTimeAsync(5000);
		expect(outcome).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(outcome).toHaveBeenCalledExactlyOnceWith("failed");
		expect(d.failed).toHaveBeenCalledOnce();

		signedOut();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(d.start).not.toHaveBeenCalled();
	});
});

describe("createSeatHold", () => {
	it("still clears a pending account after the seat unmounts", async () => {
		const store = fakeStore();
		const hold = holdOn(store);
		hold.begin();
		hold.dispose();
		expect(store.accountPending).toBe(true);
		await vi.advanceTimersByTimeAsync(HOLD_MS);
		expect(store.accountPending).toBe(false);
	});

	it("leaves a newer sign-in's pending account alone", async () => {
		const store = fakeStore();
		const first = holdOn(store);
		first.begin();
		first.dispose();
		await vi.advanceTimersByTimeAsync(HOLD_MS / 2);
		const second = holdOn(store);
		second.begin();
		await vi.advanceTimersByTimeAsync(HOLD_MS / 2);
		expect(store.accountPending).toBe(true);
		second.accountSettled();
		expect(store.accountPending).toBe(false);
	});
});
