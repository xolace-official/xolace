/** The app lock model's types (`app-lock-model.ts`). */

export type AppLockStatus = "loading" | "off" | "locked" | "unlocked";

export type AppStateName = "active" | "inactive" | "background";

/** What a system prompt is for: opening the app, or confirming the lock goes off. */
export type UnlockPurpose = "unlock" | "disable";

export type UnlockResult = "success" | "cancelled" | "failed" | "no_passcode";

export type AppLockMessage = "failed" | "no_passcode";

export type AppLockState = {
	readonly status: AppLockStatus;
	/** `null` until a read or the user sets it: the lock comes back at once meanwhile. */
	readonly timeoutMs: number | null;
	/** The app is in the foreground: a prompt can only start then. */
	readonly active: boolean;
	/** When the app last went to the background; only `background` sets it. */
	readonly awaySince: number | null;
	/**
	 * That absence began on our own prompt's passcode screen (`promptLeavesApp`), so it
	 * counts against at least a minute, even on Immediately.
	 */
	readonly awayFromPrompt: boolean;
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
	/** The stored setting couldn't be read, so it's locked and the read is tried again. */
	readonly settingUnknown: boolean;
	/**
	 * Crisis help is open on the lock (the cover's `lock-help.ts` draws it): while it is,
	 * nothing prompts by itself, and it closes onto the lock screen, not a prompt.
	 */
	readonly helpOpen: boolean;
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
	 * then the prompt itself: it doesn't drop the prompt's result, but the away clock
	 * still starts, so a cancel after a long absence locks. That absence counts against at
	 * least the default minute, so on Immediately a plain cancel doesn't lock.
	 */
	readonly promptLeavesApp?: boolean;
};

export type AppLockEvent =
	| { type: "setting-loaded"; enabled: boolean; timeoutMs: number }
	| { type: "setting-failed" }
	| { type: "app-state"; state: AppStateName; at: number }
	/** The Unlock button. */
	| { type: "unlock" }
	/** Crisis help opened or closed on the lock screen. */
	| { type: "help"; open: boolean }
	| { type: "unlock-started"; purpose: UnlockPurpose }
	| { type: "unlock-result"; generation: number; result: UnlockResult }
	| { type: "enable" }
	/** A timeout picked in Settings (#1138), or put back after its save failed. Never prompts. */
	| { type: "pick-timeout"; timeoutMs: number }
	/**
	 * The switch, turned off. `phoneCanConfirm` is false when the phone has neither a
	 * biometric nor a passcode: with nothing left to confirm the owner, it turns off at once.
	 */
	| { type: "disable"; phoneCanConfirm: boolean };

export type AppLockView = {
	readonly status: AppLockStatus;
	/** The cover is up: the app beneath is hidden, from screen readers too. */
	readonly covered: boolean;
	/**
	 * Nothing the app starts by itself opens: the cover is up, or the app is away with the
	 * lock on, where a link or a notification tap can reach JS before the return locks.
	 */
	readonly holdsNavigation: boolean;
	/** The lock is turned on (locked or not). */
	readonly on: boolean;
	/** Start the system prompt now, for this purpose. */
	readonly prompt: UnlockPurpose | null;
	readonly unlocking: boolean;
	readonly message: AppLockMessage | null;
};
