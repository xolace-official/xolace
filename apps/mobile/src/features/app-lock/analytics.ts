import type { PostHog } from "posthog-react-native";
import { lockTimeoutOf } from "@/features/app-lock/app-lock-setting";
import { LOCK_TIMEOUT_IDS, type LockTimeout } from "@/lib/lock-timeouts";

/**
 * What the app tells PostHog about the app lock (#1138): turned on, turned off, and the
 * timeout changed. Only the data hooks call these, after the change is saved.
 *
 * Never sent: an unlock, a failed or cancelled prompt, or anything else about how someone
 * uses their phone. The timeout goes as its choice, never as a number. Rules:
 * `.agents/rules/analytics.md`; events: `docs/analytics/app-lock.md`.
 */

interface Timeout {
	timeout: LockTimeout;
}

interface AppLockEvents {
	app_lock_disabled: Record<string, never>;
	app_lock_enabled: Timeout;
	app_lock_timeout_changed: Timeout;
}
type AppLockEvent = keyof AppLockEvents;

const isTimeout = (value: unknown): value is LockTimeout =>
	(LOCK_TIMEOUT_IDS as readonly unknown[]).includes(value);

type Check = (value: unknown) => boolean;

/**
 * Every key each event may carry, with the values it may take; a key added to a type and
 * not here fails to compile.
 */
const APP_LOCK_EVENT_PROPS = {
	app_lock_disabled: {},
	app_lock_enabled: { timeout: isTimeout },
	app_lock_timeout_changed: { timeout: isTimeout },
} as const satisfies {
	[E in AppLockEvent]: { readonly [K in keyof AppLockEvents[E]]: Check };
};

type Capture = Pick<PostHog, "capture">;

/** Only the event's own keys, with values it allows, leave the app. */
export function allowlisted<E extends AppLockEvent>(
	event: E,
	properties: AppLockEvents[E]
) {
	const checks: Readonly<Record<string, Check>> = APP_LOCK_EVENT_PROPS[event];
	const kept: Record<string, string | number | boolean> = {};
	for (const [key, value] of Object.entries(properties)) {
		const allows = Object.hasOwn(checks, key) ? checks[key] : undefined;
		if (
			allows?.(value) &&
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
