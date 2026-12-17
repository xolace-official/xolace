import type {
	AppLockState,
	AppLockView,
} from "@/features/app-lock/app-lock-types";

/** What the app lock's state shows, and whether to start a system prompt now. */
export function appLockView(state: AppLockState): AppLockView {
	const canPrompt =
		state.active &&
		!state.unlocking &&
		(state.due === "unlock"
			? state.status === "locked" && !state.helpOpen
			: state.status === "unlocked");
	const covered = state.status === "loading" || state.status === "locked";
	return {
		covered,
		// Away with the lock on: a link or a tap can arrive before the return locks.
		holdsNavigation:
			covered || (state.status === "unlocked" && state.awaySince !== null),
		message: state.message,
		on: state.status === "locked" || state.status === "unlocked",
		prompt: canPrompt ? state.due : null,
		status: state.status,
		unlocking: state.unlocking !== null,
	};
}
