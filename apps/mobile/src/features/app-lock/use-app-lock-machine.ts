import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { AppState } from "react-native";
import {
	appLockStep,
	initialAppLock,
} from "@/features/app-lock/app-lock-model";
import type {
	AppLockEvent,
	AppLockState,
} from "@/features/app-lock/app-lock-types";
import { PROMPT_LEAVES_APP } from "@/features/app-lock/device-lock";
import { clearFreshSignIn, isFreshSignIn } from "@/lib/fresh-sign-in";

interface Machine {
	readonly account: string | null;
	readonly lock: AppLockState;
}

/** A fresh model for this account (none mid sign-out): locked until its setting loads. */
const startFor = (account: string | null): Machine => ({
	account,
	lock: initialAppLock(AppState.currentState === "active", {
		promptLeavesApp: PROMPT_LEAVES_APP,
		signedInNow: account !== null && isFreshSignIn(),
	}),
});

/**
 * The model in a ref as well as state, so an event's next state is known at once (the
 * prompt's generation). A different account starts it over without remounting the app.
 */
export function useAppLockMachine(account: string | null) {
	const [machine, setMachine] = useState(() => startFor(account));
	const ref = useRef(machine);
	if (machine.account !== account) {
		setMachine(startFor(account));
	}
	// biome-ignore lint/plugin/no-unreasoned-effect: points the event ref at a new account's machine before paint; send also writes it, so no effect event.
	useLayoutEffect(() => {
		if (ref.current.account !== machine.account) {
			ref.current = machine;
		}
	}, [machine]);
	// The sign-in has been counted; a later account (no new sign-in) locks as usual.
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the fresh-sign-in flag (module state) once an account has started.
	useEffect(() => {
		if (account) {
			clearFreshSignIn();
		}
	}, [account]);
	// biome-ignore lint/plugin/no-manual-memo: in use-app-lock's and use-lock-settings' effect deps.
	const send = useCallback((event: AppLockEvent) => {
		ref.current = {
			account: ref.current.account,
			lock: appLockStep(ref.current.lock, event),
		};
		setMachine(ref.current);
		return ref.current.lock;
	}, []);
	// biome-ignore lint/plugin/no-manual-memo: in use-app-lock's and use-lock-settings' effect deps.
	const read = useCallback(() => ref.current.lock, []);
	/** The account the model is for now, to drop a late answer for one that's gone. */
	// biome-ignore lint/plugin/no-manual-memo: in use-app-lock's and use-lock-settings' effect deps.
	const owner = useCallback(() => ref.current.account, []);
	return { owner, read, send, state: machine.lock };
}
