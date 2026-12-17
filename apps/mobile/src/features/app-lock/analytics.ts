import type { PostHog } from "posthog-react-native";
import { lockTimeoutOf } from "@/features/app-lock/app-lock-setting";
import type { LockTimeout } from "@/lib/lock-timeouts";

/**
 * What the app tells PostHog about the app lock (#1138): turned on, turned off, and the
 * timeout changed. Only the data hooks call these, after the change is saved.
 *
 * Never sent: an unlock, a failed or cancelled prompt, or anything else about how someone
 * uses their phone. The timeout goes as its choice, never as a number. Rules:
 * `.agents/rules/analytics.md`; events: `docs/analytics/app-lock.md`.
 */

type Timeout = { timeout: LockTimeout };

type AppLockEvents = {
	app_lock_disabled: Record<string, never>;
	app_lock_enabled: Timeout;
	app_lock_timeout_changed: Timeout;
};
type AppLockEvent = keyof AppLockEvents;

/** Every key each event may carry; a key added to a type and not here fails to compile. */
const APP_LOCK_EVENT_KEYS = {
	app_lock_disabled: [],
	app_lock_enabled: ["timeout"],
	app_lock_timeout_changed: ["timeout"],
} as const satisfies {
	[E in AppLockEvent]: readonly (keyof AppLockEvents[E])[];
};

type Capture = Pick<PostHog, "capture">;

/** Only the event's own keys, with plain values, leave the app. */
export function allowlisted<E extends AppLockEvent>(
	event: E,
	properties: AppLockEvents[E]
) {
	const allowed: readonly string[] = APP_LOCK_EVENT_KEYS[event];
	const kept: Record<string, string | number | boolean> = {};
	for (const [key, value] of Object.entries(properties)) {
		if (
			allowed.includes(key) &&
			(typeof value === "string" ||
				typeof value === "number" ||
				typeof value === "boolean")
		) {
			kept[key] = value;
		}
	}
	return kept;
}

function capture<E extends AppLockEvent>(
	posthog: Capture,
	event: E,
	properties: AppLockEvents[E]
) {
	try {
		posthog.capture(event, allowlisted(event, properties));
	} catch (error) {
		console.error(`[app-lock] ${event} capture failed`, error);
	}
}

export const trackAppLockEnabled = (posthog: Capture, timeoutMs: number) =>
	capture(posthog, "app_lock_enabled", { timeout: lockTimeoutOf(timeoutMs) });

export const trackAppLockDisabled = (posthog: Capture) =>
	capture(posthog, "app_lock_disabled", {});

export const trackAppLockTimeoutChanged = (
	posthog: Capture,
	timeoutMs: number
) =>
	capture(posthog, "app_lock_timeout_changed", {
		timeout: lockTimeoutOf(timeoutMs),
	});
