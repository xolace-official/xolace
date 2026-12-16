/**
 * How the app lock setting sits in SecureStore: one item per Clerk user on this device,
 * never on Xolace's servers. Pure, so a bad value is caught here, not in the hook.
 */

/** Until the picker lands (#1138), the lock comes back after a minute in the background. */
export const DEFAULT_TIMEOUT_MS = 60_000;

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
	const timeoutMs =
		"timeoutMs" in value &&
		typeof value.timeoutMs === "number" &&
		value.timeoutMs >= 0
			? value.timeoutMs
			: DEFAULT_TIMEOUT_MS;
	return { enabled: value.enabled, timeoutMs };
}

export const writeSetting = (setting: AppLockSetting) =>
	JSON.stringify(setting);
