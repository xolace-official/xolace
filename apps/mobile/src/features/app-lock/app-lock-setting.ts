/**
 * How the app lock setting sits in SecureStore: one item per Clerk user on this device,
 * never on Xolace's servers. Pure, so a bad value is caught here, not in the hook.
 */
import { LOCK_TIMEOUT_IDS, type LockTimeout } from "@/lib/lock-timeouts";

const MINUTE = 60_000;

const TIMEOUT_MS: Record<LockTimeout, number> = {
	"1_hour": 60 * MINUTE,
	"1_minute": MINUTE,
	"5_minutes": 5 * MINUTE,
	"15_minutes": 15 * MINUTE,
	immediately: 0,
};

/** A new lock starts here, and a stored timeout that isn't a choice reads as it. */
const DEFAULT_TIMEOUT: LockTimeout = "1_minute";

/** The only timeouts the picker offers, and the only ones a stored setting may hold. */
export const LOCK_TIMEOUTS = LOCK_TIMEOUT_IDS.map((id) => ({
	id,
	ms: TIMEOUT_MS[id],
}));

export const DEFAULT_TIMEOUT_MS = TIMEOUT_MS[DEFAULT_TIMEOUT];

/** The choice a timeout is; one that isn't a choice reads as the default. */
export const lockTimeoutOf = (ms: number): LockTimeout =>
	LOCK_TIMEOUTS.find((t) => t.ms === ms)?.id ?? DEFAULT_TIMEOUT;

export const timeoutMsOf = (id: LockTimeout): number =>
	TIMEOUT_MS[id] ?? DEFAULT_TIMEOUT_MS;

export interface AppLockSetting {
	readonly enabled: boolean;
	readonly timeoutMs: number;
}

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
