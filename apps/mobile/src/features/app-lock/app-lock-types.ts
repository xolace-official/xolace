/** The app lock model's types (`app-lock-model.ts`). */

export type AppLockStatus = "loading" | "off" | "locked" | "unlocked";

export type AppStateName = "active" | "inactive" | "background";

/** What a system prompt is for: opening the app, or confirming the lock goes off. */
export type UnlockPurpose = "unlock" | "disable";

export type UnlockResult = "success" | "cancelled" | "failed" | "no_passcode";

export type AppLockMessage = "failed" | "no_passcode";

/**
 * When something happened: the wall clock, and a steady one (`performance.now()`) that
 * never goes back, so a clock set back can't shorten an absence (`away-clock.ts`).
 */
export interface Moment {
	readonly at: number;
	readonly steady: number;
}

/**
 * An absence from the app. `prompt`: it began on our own prompt's passcode screen
 * (`promptLeavesApp`), which isn't time away up to a grace. `settle`: that prompt ended
 * while its screen still covered the app, so the clock runs from its result.
 */
export type Away = Moment & { readonly kind: "plain" | "prompt" | "settle" };

export interface AppLockState {
	/** The app is in the foreground: a prompt can only start then. */
	readonly active: boolean;
	/**
	 * Away since the app last went to the background; only `background` starts one. While
	 * off it is kept only if it reached the timeout, for a turn-off whose save fails.
	 */
	readonly away: Away | null;
	/** A prompt the view should ask for once the app is active. */
	readonly due: UnlockPurpose | null;
	/** Bumped by every background transition, so a result from before it is stale. */
	readonly generation: number;
	/**
	 * Crisis help is open on the lock (the cover's `lock-help.ts` draws it): while it is,
	 * nothing prompts by itself, and it closes onto the lock screen, not a prompt.
	 */
	readonly helpOpen: boolean;
	readonly message: AppLockMessage | null;
	/** The phone's facts the rules depend on (`AppLockOptions`). */
	readonly promptLeavesApp: boolean;
	/** The stored setting couldn't be read, so it's locked and the read is tried again. */
	readonly settingUnknown: boolean;
	readonly signedInNow: boolean;
	readonly status: AppLockStatus;
	/** `null` until a read or the user sets it: the lock comes back at once meanwhile. */
	readonly timeoutMs: number | null;
	/**
	 * The prompt running now, and the generation its result must match. `left`: its
	 * passcode screen has sent the app away once (`promptLeavesApp`); a second absence
	 * means the prompt is over, even if its result never comes.
	 */
	readonly unlocking: {
		readonly purpose: UnlockPurpose;
		readonly generation: number;
		readonly left: boolean;
	} | null;
}

export interface AppLockOptions {
	/**
	 * The system prompt's passcode screen is a separate screen that sends the app to the
	 * background (Android 7–10, API 24–29). A background that starts during our own prompt
	 * is then the prompt itself: it keeps the prompt's result, and its time isn't time away
	 * up to a grace (`away-clock.ts`). Once the result is in, the chosen timeout runs.
	 */
	readonly promptLeavesApp?: boolean;
	/**
	 * The session was created by a sign-in moments ago, not restored at launch: whoever
	 * holds the phone just proved who they are, so the lock starts unlocked (story 35).
	 */
	readonly signedInNow?: boolean;
}

export type AppLockEvent =
	| { type: "setting-loaded"; enabled: boolean; timeoutMs: number }
	| { type: "setting-failed" }
	| ({ type: "app-state"; state: AppStateName } & Moment)
	/** The Unlock button. */
	| { type: "unlock" }
	/** Crisis help opened or closed on the lock screen. */
	| { type: "help"; open: boolean }
	| { type: "unlock-started"; purpose: UnlockPurpose }
	| ({
			type: "unlock-result";
			generation: number;
			result: UnlockResult;
	  } & Moment)
	| { type: "enable" }
	/** A turn-off whose save failed: the lock is back, and time away while off counts. */
	| { type: "turn-off-failed" }
	/** A timeout picked in Settings (#1138), or put back after its save failed. Never prompts. */
	| { type: "pick-timeout"; timeoutMs: number }
	/**
	 * The switch, turned off. `phoneCanConfirm` is false when the phone has neither a
	 * biometric nor a passcode: with nothing left to confirm the owner, it turns off at once.
	 */
	| { type: "disable"; phoneCanConfirm: boolean };

export interface AppLockView {
	/**
	 * The private screens may block screenshots and recording: on and unlocked, at home or
	 * away. Never while covered, so crisis help in the cover can be kept (#1141).
	 */
	readonly blocksCapture: boolean;
	/** iOS blurs the app switcher's preview: whenever the lock is on. */
	readonly blursSwitcher: boolean;
	/** The cover is up: the app beneath is hidden, from screen readers too. */
	readonly covered: boolean;
	/**
	 * Nothing the app starts by itself opens: the cover is up, or the app is away with the
	 * lock on, where a link or a notification tap can reach JS before the return locks.
	 */
	readonly holdsNavigation: boolean;
	readonly message: AppLockMessage | null;
	/** The lock is turned on (locked or not). */
	readonly on: boolean;
	/** Start the system prompt now, for this purpose. */
	readonly prompt: UnlockPurpose | null;
	readonly status: AppLockStatus;
	readonly unlocking: boolean;
}
