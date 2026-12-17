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
	promptAbandoned,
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
	if (state.status === "loading") {
		return { ...state, active };
	}
	if (state.status === "off") {
		return offStep(state, event);
	}
	const pending = state.unlocking;
	if (event.state === "background") {
		if (pending && state.promptLeavesApp && !pending.left) {
			// The prompt's own passcode screen: its result still counts, and its time isn't
			// time away up to a grace.
			return {
				...state,
				active,
				away: state.away ?? awayFrom("prompt", event),
				unlocking: { ...pending, left: true },
			};
		}
		return {
			...state,
			active,
			away: state.away ?? awayFrom("plain", event),
			// Coming back to a locked app shows the lock again, so it prompts once more.
			due: state.status === "locked" ? "unlock" : null,
			generation: state.generation + 1,
			// Its screen already came back once, so that prompt is over: a result, if one
			// ever comes, is stale.
			unlocking: pending?.left ? null : pending,
		};
	}
	if (!active || state.away === null) {
		return { ...state, active };
	}
	const away = state.away;
	const back = { ...state, active, away: null };
	const expired = awayExpired(away, event, state.timeoutMs ?? 0);
	if (pending && away.kind === "prompt" && promptAbandoned(away, event)) {
		// Its result never came: the prompt is over, the time past the grace counts, and a
		// late result is stale.
		const over = {
			...back,
			due: state.status === "locked" ? ("unlock" as const) : null,
			generation: state.generation + 1,
			unlocking: null,
		};
		return state.status === "unlocked" && expired ? lock(over) : over;
	}
	return state.status === "unlocked" && expired ? lock(back) : back;
}

/**
 * Off, the clock still runs, for a turn-off whose save may yet fail (`turnOffFailed`, the
 * only reader): an absence is kept only if it reached the timeout. Nothing says the save
 * landed, so a kept one stays until the next turn-on (`settled`) or a new account's model.
 */
function offStep(
	state: AppLockState,
	event: Extract<AppLockEvent, { type: "app-state" }>
): AppLockState {
	const active = event.state === "active";
	if (event.state === "background") {
		return { ...state, active, away: state.away ?? awayFrom("plain", event) };
	}
	if (!active || state.away === null) {
		return { ...state, active };
	}
	const expired = awayExpired(state.away, event, state.timeoutMs ?? 0);
	return { ...state, active, away: expired ? state.away : null };
}

/**
 * A turn-off whose save failed: on again, as it was before, so time away since it went
 * off counts. Back already: locked if that absence reached the timeout. Still away: the
 * return reads the clock.
 */
export function turnOffFailed(state: AppLockState): AppLockState {
	if (state.status !== "off") {
		return state;
	}
	const on: AppLockState = {
		...state,
		due: null,
		settingUnknown: false,
		status: "unlocked",
		timeoutMs: state.timeoutMs ?? DEFAULT_TIMEOUT_MS,
	};
	if (!state.active) {
		return on;
	}
	return state.away ? lock({ ...on, away: null }) : on;
}

export function resultStep(
	state: AppLockState,
	event: Extract<AppLockEvent, { type: "unlock-result" }>
): AppLockState {
	const running = state.unlocking;
	if (!running) {
		return state;
	}
	if (event.generation !== running.generation) {
		// An earlier prompt's result, after it was given up: the one running now stays.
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
