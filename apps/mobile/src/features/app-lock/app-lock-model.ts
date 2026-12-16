/**
 * The app lock's rules (#1135), pure: events in, what to show and whether to start the
 * system prompt out. No React, native modules or clock: every app-state event carries
 * its own time. `use-app-lock.ts` binds it to local authentication, SecureStore and
 * `AppState`.
 */

export type AppLockStatus = "loading" | "off" | "locked" | "unlocked";

export type AppStateName = "active" | "inactive" | "background";

/** What a system prompt is for: opening the app, or confirming the lock goes off. */
export type UnlockPurpose = "unlock" | "disable";

export type UnlockResult = "success" | "cancelled" | "failed" | "no_passcode";

export type AppLockMessage = "failed" | "no_passcode";

export type AppLockState = {
	readonly status: AppLockStatus;
	readonly timeoutMs: number;
	/** The app is in the foreground: a prompt can only start then. */
	readonly active: boolean;
	/** When the app last went to the background; only `background` sets it. */
	readonly awaySince: number | null;
	/** A prompt the view should ask for once the app is active. */
	readonly due: UnlockPurpose | null;
	/** The prompt running now, and the generation its result must match. */
	readonly unlocking: {
		readonly purpose: UnlockPurpose;
		readonly generation: number;
	} | null;
	/** Bumped by every background transition, so a result from before it is stale. */
	readonly generation: number;
	readonly message: AppLockMessage | null;
	/** The phone's facts the rules depend on (`AppLockOptions`). */
	readonly promptLeavesApp: boolean;
	readonly signedInNow: boolean;
};

export type AppLockOptions = {
	/**
	 * The session was created by a sign-in moments ago, not restored at launch: whoever
	 * holds the phone just proved who they are, so the lock starts unlocked (story 35).
	 */
	readonly signedInNow?: boolean;
	/**
	 * The system prompt's passcode screen is a separate screen that sends the app to the
	 * background (Android 9 and 10). A background that starts during our own prompt is
	 * then the prompt itself: it neither starts the away clock nor drops its result.
	 */
	readonly promptLeavesApp?: boolean;
};

export type AppLockEvent =
	| { type: "setting-loaded"; enabled: boolean; timeoutMs: number }
	| { type: "setting-failed" }
	| { type: "app-state"; state: AppStateName; at: number }
	/** The Unlock button. */
	| { type: "unlock" }
	| { type: "unlock-started"; purpose: UnlockPurpose }
	| { type: "unlock-result"; generation: number; result: UnlockResult }
	| { type: "enable" }
	/**
	 * The switch, turned off. `phoneCanConfirm` is false when the phone has neither a
	 * biometric nor a passcode: with nothing left to confirm the owner, it turns off at once.
	 */
	| { type: "disable"; phoneCanConfirm: boolean };

export type AppLockView = {
	readonly status: AppLockStatus;
	/** The cover is up: the app beneath is hidden, from screen readers too. */
	readonly covered: boolean;
	/** The lock is turned on (locked or not). */
	readonly on: boolean;
	/** Start the system prompt now, for this purpose. */
	readonly prompt: UnlockPurpose | null;
	readonly unlocking: boolean;
	readonly message: AppLockMessage | null;
};

export const initialAppLock = (
	active: boolean,
	{ promptLeavesApp = false, signedInNow = false }: AppLockOptions = {}
): AppLockState => ({
	active,
	awaySince: null,
	due: null,
	generation: 0,
	message: null,
	promptLeavesApp,
	signedInNow,
	status: "loading",
	timeoutMs: 0,
	unlocking: null,
});

const lock = (state: AppLockState): AppLockState => ({
	...state,
	due: "unlock",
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
			return { ...state, active };
		}
		return {
			...state,
			active,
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
	const back = { ...state, active, awaySince: null };
	// A clock that moved backwards can't prove the timeout hasn't passed.
	const expired = away < 0 || away >= state.timeoutMs;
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
		return event.result === "success"
			? { ...done, awaySince: null, status: "off" }
			: done;
	}
	switch (event.result) {
		case "success":
			return { ...done, message: null, status: "unlocked" };
		case "cancelled":
			return { ...done, message: null };
		default:
			return { ...done, message: event.result };
	}
}

export function appLockStep(
	state: AppLockState,
	event: AppLockEvent
): AppLockState {
	switch (event.type) {
		case "setting-loaded":
			if (state.status !== "loading") {
				return state;
			}
			if (!event.enabled) {
				return { ...state, status: "off", timeoutMs: event.timeoutMs };
			}
			return state.signedInNow
				? { ...state, status: "unlocked", timeoutMs: event.timeoutMs }
				: lock({ ...state, timeoutMs: event.timeoutMs });
		case "setting-failed":
			return state.status === "loading" ? lock(state) : state;
		case "app-state":
			return appStateStep(state, event);
		case "unlock":
			return state.status === "locked" && !state.unlocking
				? { ...state, due: "unlock" }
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
			return state.status === "off"
				? { ...state, awaySince: null, status: "unlocked" }
				: state;
		case "disable":
			if (state.status !== "unlocked" || state.unlocking) {
				return state;
			}
			return event.phoneCanConfirm
				? { ...state, due: "disable" }
				: { ...state, awaySince: null, due: null, status: "off" };
		default:
			return state;
	}
}

export function appLockView(state: AppLockState): AppLockView {
	const canPrompt =
		state.active &&
		!state.unlocking &&
		(state.due === "unlock"
			? state.status === "locked"
			: state.status === "unlocked");
	return {
		covered: state.status === "loading" || state.status === "locked",
		message: state.message,
		on: state.status === "locked" || state.status === "unlocked",
		prompt: canPrompt ? state.due : null,
		status: state.status,
		unlocking: state.unlocking !== null,
	};
}
