/**
 * The app lock's steps that move its away clock (#1135, #1138): the app going away and
 * coming back, and a prompt's result, which may come while its passcode screen still
 * covers the app. `app-lock-model.ts` routes the events here.
 */
import { DEFAULT_TIMEOUT_MS } from "@/features/app-lock/app-lock-setting";
import type {
	AppLockEvent,
	AppLockState,
} from "@/features/app-lock/app-lock-types";
import {
	awayExpired,
	awayFrom,
	settleFrom,
} from "@/features/app-lock/away-clock";

/** The setting is known now (the user chose, or a read): an unread timeout is the default. */
export const settled = (
	state: AppLockState,
	status: "off" | "unlocked"
): AppLockState => ({
	...state,
	away: null,
	due: null,
	settingUnknown: false,
	status,
	timeoutMs: state.timeoutMs ?? DEFAULT_TIMEOUT_MS,
});

export const lock = (state: AppLockState): AppLockState => ({
	...state,
	due: "unlock",
	helpOpen: false,
	message: null,
	status: "locked",
});

export function appStateStep(
	state: AppLockState,
	event: Extract<AppLockEvent, { type: "app-state" }>
): AppLockState {
	const active = event.state === "active";
	if (state.status === "loading" || state.status === "off") {
		return { ...state, active };
	}
	if (event.state === "background") {
		if (state.unlocking && state.promptLeavesApp) {
			// The prompt's own passcode screen: its result still counts, and its time isn't
			// time away up to a grace.
			return {
				...state,
				active,
				away: state.away ?? awayFrom("prompt", event),
			};
		}
		return {
			...state,
			active,
			away: state.away ?? awayFrom("plain", event),
			// Coming back to a locked app shows the lock again, so it prompts once more.
			due: state.status === "locked" ? "unlock" : null,
			generation: state.generation + 1,
		};
	}
	if (!active || state.away === null) {
		return { ...state, active };
	}
	const back = { ...state, active, away: null };
	const expired = awayExpired(state.away, event, state.timeoutMs ?? 0);
	return state.status === "unlocked" && expired ? lock(back) : back;
}

export function resultStep(
	state: AppLockState,
	event: Extract<AppLockEvent, { type: "unlock-result" }>
): AppLockState {
	const running = state.unlocking;
	if (!running) {
		return state;
	}
	if (event.generation !== state.generation) {
		return { ...state, unlocking: null };
	}
	// Its result came while its passcode screen still covered the app: the prompt is over,
	// so the timeout runs from here (less any time past the grace), past the return as
	// that screen closes.
	const behind =
		!state.active && state.away?.kind === "prompt" ? state.away : null;
	const ended = behind ? settleFrom(behind, event) : null;
	const done = { ...state, away: ended ?? state.away, unlocking: null };
	if (running.purpose === "disable") {
		if (event.result === "success") {
			return settled(done, "off");
		}
		// Kept on, after a passcode screen left open past the grace and the timeout.
		const overran = behind && awayExpired(behind, event, state.timeoutMs ?? 0);
		return overran ? lock({ ...done, away: null }) : done;
	}
	switch (event.result) {
		case "success":
			// Just proved who they are, so neither the prompt nor the return as its screen
			// closes is time away, however late JS sees that return.
			return { ...done, away: null, message: null, status: "unlocked" };
		case "cancelled":
			return { ...done, message: null };
		default:
			return { ...done, message: event.result };
	}
}
