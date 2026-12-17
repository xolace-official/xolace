/**
 * The app lock's rules (#1135), pure: events in, what to show and whether to start the
 * system prompt out (`app-lock-view.ts`). No React, native modules or clock: every
 * app-state event carries its own time. `use-app-lock.ts` binds it to local
 * authentication, SecureStore and `AppState`.
 */

import { DEFAULT_TIMEOUT_MS } from "@/features/app-lock/app-lock-setting";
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
	awayFromPrompt: false,
	awaySince: null,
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

/** The setting is known now (the user chose, or a read): an unread timeout is the default. */
const settled = (
	state: AppLockState,
	status: "off" | "unlocked"
): AppLockState => ({
	...state,
	...here,
	due: null,
	settingUnknown: false,
	status,
	timeoutMs: state.timeoutMs ?? DEFAULT_TIMEOUT_MS,
});

/** Back, or just proved who they are: no absence is running. */
const here = { awayFromPrompt: false, awaySince: null } as const;

const lock = (state: AppLockState): AppLockState => ({
	...state,
	due: "unlock",
	helpOpen: false,
	message: null,
	status: "locked",
});

function appStateStep(
	state: AppLockState,
	event: Extract<AppLockEvent, { type: "app-state" }>
): AppLockState {
	const active = event.state === "active";
	if (state.status === "loading" || state.status === "off") {
		return { ...state, active };
	}
	if (event.state === "background") {
		if (state.unlocking && state.promptLeavesApp) {
			// The prompt's own passcode screen: its result still counts, but the clock runs,
			// so someone who leaves from there and cancels much later meets the lock.
			return state.awaySince === null
				? { ...state, active, awayFromPrompt: true, awaySince: event.at }
				: { ...state, active };
		}
		return {
			...state,
			active,
			awayFromPrompt: state.awaySince === null ? false : state.awayFromPrompt,
			awaySince: state.awaySince ?? event.at,
			// Coming back to a locked app shows the lock again, so it prompts once more.
			due: state.status === "locked" ? "unlock" : null,
			generation: state.generation + 1,
		};
	}
	if (!active || state.awaySince === null) {
		return { ...state, active };
	}
	const away = event.at - state.awaySince;
	const back = { ...state, active, ...here };
	// Our own passcode screen isn't time away until it runs past the default.
	const floor = state.awayFromPrompt ? DEFAULT_TIMEOUT_MS : 0;
	const limit = Math.max(state.timeoutMs ?? 0, floor);
	// A clock that moved backwards can't prove the timeout hasn't passed.
	const expired = away < 0 || away >= limit;
	return state.status === "unlocked" && expired ? lock(back) : back;
}

function resultStep(
	state: AppLockState,
	event: Extract<AppLockEvent, { type: "unlock-result" }>
): AppLockState {
	const running = state.unlocking;
	if (!running) {
		return state;
	}
	const done = { ...state, unlocking: null };
	if (event.generation !== state.generation) {
		return done;
	}
	if (running.purpose === "disable") {
		return event.result === "success" ? settled(done, "off") : done;
	}
	switch (event.result) {
		case "success":
			// Just proved who they are, so time spent at the prompt isn't time away.
			return { ...done, ...here, message: null, status: "unlocked" };
		case "cancelled":
			return { ...done, message: null };
		default:
			return { ...done, message: event.result };
	}
}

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
				unlocking: { generation: state.generation, purpose: event.purpose },
			};
		case "unlock-result":
			return resultStep(state, event);
		case "enable":
			return state.status === "off" ? settled(state, "unlocked") : state;
		case "pick-timeout":
			// Only the next absence reads it, so it lands locked or mid-prompt too: an
			// undone save that finishes after the app locked still sticks.
			return state.status === "unlocked" || state.status === "locked"
				? { ...state, timeoutMs: event.timeoutMs }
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
