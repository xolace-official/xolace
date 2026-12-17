/**
 * The app lock's rules (#1135), pure: events in, what to show and whether to start the
 * system prompt out (`app-lock-view.ts`). No React, native modules or clock: events
 * carry their own time (`away-clock.ts`). `use-app-lock.ts` binds it to local
 * authentication, SecureStore and `AppState`.
 */

import {
	appStateStep,
	lock,
	resultStep,
	settled,
	turnOffFailed,
} from "@/features/app-lock/app-lock-steps";
import type {
	AppLockEvent,
	AppLockOptions,
	AppLockState,
} from "@/features/app-lock/app-lock-types";
import { appLockView } from "@/features/app-lock/app-lock-view";

export const initialAppLock = (
	active: boolean,
	{ promptLeavesApp = false, signedInNow = false }: AppLockOptions = {}
): AppLockState => ({
	active,
	away: null,
	due: null,
	generation: 0,
	helpOpen: false,
	message: null,
	promptLeavesApp,
	settingUnknown: false,
	signedInNow,
	status: "loading",
	timeoutMs: null,
	unlocking: null,
});

/** A read that succeeds after the first one failed: the lock takes what's stored. */
function settingRetried(
	state: AppLockState,
	event: Extract<AppLockEvent, { type: "setting-loaded" }>
): AppLockState {
	if (!state.settingUnknown) {
		return state;
	}
	if (event.enabled) {
		return { ...state, settingUnknown: false, timeoutMs: event.timeoutMs };
	}
	// Never on: the cover goes, but not from under a prompt whose result is still due.
	return state.unlocking
		? state
		: { ...settled(state, "off"), message: null, timeoutMs: event.timeoutMs };
}

export function appLockStep(
	state: AppLockState,
	event: AppLockEvent
): AppLockState {
	switch (event.type) {
		case "setting-loaded":
			if (state.status !== "loading") {
				return settingRetried(state, event);
			}
			if (!event.enabled) {
				return { ...state, status: "off", timeoutMs: event.timeoutMs };
			}
			return state.signedInNow
				? { ...state, status: "unlocked", timeoutMs: event.timeoutMs }
				: lock({ ...state, timeoutMs: event.timeoutMs });
		case "setting-failed":
			return state.status === "loading"
				? lock({ ...state, settingUnknown: true })
				: state;
		case "app-state":
			return appStateStep(state, event);
		case "unlock":
			return state.status === "locked" && !state.unlocking
				? { ...state, due: "unlock" }
				: state;
		case "help":
			// Either way the due prompt goes: the lock's one automatic prompt is spent.
			return state.status === "locked"
				? { ...state, due: null, helpOpen: event.open }
				: state;
		case "unlock-started":
			if (appLockView(state).prompt !== event.purpose) {
				return state;
			}
			return {
				...state,
				due: null,
				message: null,
				unlocking: {
					generation: state.generation,
					left: false,
					purpose: event.purpose,
				},
			};
		case "unlock-result":
			return resultStep(state, event);
		case "enable":
			return state.status === "off" ? settled(state, "unlocked") : state;
		case "turn-off-failed":
			return turnOffFailed(state);
		case "pick-timeout":
			// Only the next absence reads it, so an undo that lands after a lock still sticks.
			// Its save writes the whole setting, so a read still under way can't undo it.
			return state.status === "unlocked" || state.status === "locked"
				? { ...state, settingUnknown: false, timeoutMs: event.timeoutMs }
				: state;
		case "disable":
			if (state.status !== "unlocked" || state.unlocking) {
				return state;
			}
			return event.phoneCanConfirm
				? { ...state, due: "disable" }
				: settled(state, "off");
		default:
			return state;
	}
}
