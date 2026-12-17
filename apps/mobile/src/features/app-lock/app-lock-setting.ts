/**
 * How the app lock setting sits in SecureStore: one item per Clerk user on this device,
 * never on Xolace's servers. Pure, so a bad value is caught here, not in the hook.
 */

/** How long Xolace may stay in the background before it locks again (#1138). */
export type LockTimeout =
	| "immediately"
	| "1_minute"
	| "5_minutes"
	| "15_minutes"
	| "1_hour";

const MINUTE = 60_000;

type Timeout = { id: LockTimeout; ms: number };

/** A new lock starts here, and a stored timeout that isn't a choice reads as it. */
const DEFAULT_TIMEOUT: Timeout = { id: "1_minute", ms: MINUTE };

/** The only timeouts the picker offers, and the only ones a stored setting may hold. */
export const LOCK_TIMEOUTS: readonly Timeout[] = [
	{ id: "immediately", ms: 0 },
	DEFAULT_TIMEOUT,
	{ id: "5_minutes", ms: 5 * MINUTE },
	{ id: "15_minutes", ms: 15 * MINUTE },
	{ id: "1_hour", ms: 60 * MINUTE },
];

export const DEFAULT_TIMEOUT_MS = DEFAULT_TIMEOUT.ms;

/** The choice a timeout is; one that isn't a choice reads as the default. */
export const lockTimeoutOf = (ms: number): LockTimeout =>
	LOCK_TIMEOUTS.find((t) => t.ms === ms)?.id ?? DEFAULT_TIMEOUT.id;

export const timeoutMsOf = (id: LockTimeout): number =>
	LOCK_TIMEOUTS.find((t) => t.id === id)?.ms ?? DEFAULT_TIMEOUT.ms;

export type AppLockSetting = {
	readonly enabled: boolean;
	readonly timeoutMs: number;
};

const OFF: AppLockSetting = {
	enabled: false,
	timeoutMs: DEFAULT_TIMEOUT_MS,
};

/** SecureStore keys allow letters, digits, `.`, `-` and `_`; Clerk ids are `user_…`. */
export const settingKey = (userId: string) =>
	`xolace.app-lock.${userId.replace(/[^\w.-]/g, "_")}`;

/**
 * `null` (never set) is off. Anything unreadable throws, so the caller treats it as
 * a failed read and stays locked, never as off.
 */
export function parseSetting(raw: string | null): AppLockSetting {
	if (raw === null) {
		return OFF;
	}
	const value: unknown = JSON.parse(raw);
	if (
		typeof value !== "object" ||
		value === null ||
		!("enabled" in value) ||
		typeof value.enabled !== "boolean"
	) {
		throw new Error("unreadable app lock setting");
	}
	const stored = "timeoutMs" in value ? value.timeoutMs : undefined;
	const timeoutMs =
		typeof stored === "number" && LOCK_TIMEOUTS.some((t) => t.ms === stored)
			? stored
			: DEFAULT_TIMEOUT_MS;
	return { enabled: value.enabled, timeoutMs };
}

export const writeSetting = (setting: AppLockSetting) =>
	JSON.stringify(setting);
