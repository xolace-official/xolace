import type { HoldDeps, SeatHold } from "../sign-in-flow";

/**
 * The test sign-in's seat hold. Unlike the seat buttons' (`createSeatHold`), it has
 * no deadline: it keeps first run up and account reads paused until the attempt
 * ends, however slow its requests are. The 8 s deadline is for the seated moment;
 * here it would let the gate pass through "loading" and drop this screen, with its
 * error and retry, while requests were still running.
 */
export function createTestHold({
	setAccountPending,
	setSeatHeld,
}: Pick<HoldDeps, "setAccountPending" | "setSeatHeld">): SeatHold {
	let disposed = false;
	const letGo = () => {
		setAccountPending(false);
		setSeatHeld(false);
	};
	return {
		accountSettled: () => {
			if (!disposed) {
				setAccountPending(false);
			}
		},
		appState: () => undefined,
		begin: () => {
			if (!disposed) {
				setSeatHeld(true);
				setAccountPending(true);
			}
		},
		dispose: () => {
			if (!disposed) {
				letGo();
				disposed = true;
			}
		},
		release: () => {
			if (!disposed) {
				letGo();
			}
		},
	};
}
