import type { AppLockStatus } from "@/features/app-lock/app-lock-types";

/**
 * Whether the lock's window shows crisis help in place of the lock screen. Like the root
 * gate's `readingHelp`, help swaps the content and the gate behind it stays shut: the rest
 * of the app stays covered the whole time. Help lasts only as long as the lock it opened
 * from: once the status leaves `locked` (an unlock, or a sign-out while locked), it closes,
 * so the next lock, or the next account's, opens on the lock screen. That covers every
 * account change because each one restarts the machine at `loading` (`startFor`) before
 * the new account's setting is read: keep it so, or key help on the user too.
 */
export type LockHelp = {
	readonly status: AppLockStatus;
	readonly readingHelp: boolean;
};

export type LockHelpEvent =
	| { type: "status"; status: AppLockStatus }
	| { type: "need-help" }
	/** The close button and Android back: back to the lock screen, never past it. */
	| { type: "close-help" };

export function lockHelpStep(state: LockHelp, event: LockHelpEvent): LockHelp {
	switch (event.type) {
		case "status":
			return {
				readingHelp:
					state.readingHelp &&
					state.status === "locked" &&
					event.status === "locked",
				status: event.status,
			};
		case "need-help":
			return state.status === "locked"
				? { ...state, readingHelp: true }
				: state;
		case "close-help":
			return state.readingHelp ? { ...state, readingHelp: false } : state;
		default:
			return state;
	}
}
