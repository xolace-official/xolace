import type { AppLock } from "@/features/app-lock/app-lock-data";

const ignore = () => undefined;

export const LOCK_ACTIONS: AppLock["actions"] = {
	disable: ignore,
	enable: ignore,
	help: ignore,
	pickTimeout: ignore,
	unlock: ignore,
};

type State = AppLock["state"];

export const LOCKED: State = {
	available: true,
	covered: true,
	message: null,
	on: true,
	status: "locked",
	timeout: "1_minute",
	unlocking: false,
};

export const UNLOCKING: State = { ...LOCKED, unlocking: true };

export const FAILED: State = { ...LOCKED, message: "failed" };

/** The phone's passcode was removed while the lock was on. */
export const UNAVAILABLE: State = {
	...LOCKED,
	available: false,
	message: "no_passcode",
};
