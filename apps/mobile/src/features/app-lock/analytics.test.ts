import { describe, expect, it, vi } from "vitest";
import {
	allowlisted,
	trackAppLockDisabled,
	trackAppLockEnabled,
	trackAppLockTimeoutChanged,
} from "./analytics";

const fake = () => ({ capture: vi.fn() });

describe("app lock events (#1138)", () => {
	it("sends the timeout as its choice, never a raw number", () => {
		const posthog = fake();
		trackAppLockEnabled(posthog, 0);
		trackAppLockTimeoutChanged(posthog, 3_600_000);
		expect(posthog.capture.mock.calls).toEqual([
			["app_lock_enabled", { timeout: "immediately" }],
			["app_lock_timeout_changed", { timeout: "1_hour" }],
		]);
	});

	it("drops a key the event doesn't allow, however it got there", () => {
		const sneaked = {
			timeout: "1_hour",
			unlocks: 3,
			userId: "user_a",
		} as unknown as Parameters<typeof allowlisted<"app_lock_enabled">>[1];
		expect(allowlisted("app_lock_enabled", sneaked)).toEqual({
			timeout: "1_hour",
		});
		const extra = { reason: "cancelled" } as unknown as Parameters<
			typeof allowlisted<"app_lock_disabled">
		>[1];
		expect(allowlisted("app_lock_disabled", extra)).toEqual({});
	});

	it("drops a value that isn't a string, number or boolean", () => {
		const nested = { timeout: { ms: 60_000 } } as unknown as Parameters<
			typeof allowlisted<"app_lock_timeout_changed">
		>[1];
		expect(allowlisted("app_lock_timeout_changed", nested)).toEqual({});
	});

	it("drops a timeout that isn't one of the choices", () => {
		const unknown = { timeout: "90_seconds" } as unknown as Parameters<
			typeof allowlisted<"app_lock_timeout_changed">
		>[1];
		expect(allowlisted("app_lock_timeout_changed", unknown)).toEqual({});
		expect(allowlisted("app_lock_enabled", { timeout: "immediately" })).toEqual(
			{ timeout: "immediately" }
		);
	});

	it("sends turning it off with nothing else", () => {
		const posthog = fake();
		trackAppLockDisabled(posthog);
		expect(posthog.capture).toHaveBeenCalledWith("app_lock_disabled", {});
	});

	it("never breaks the tap when the capture throws", () => {
		const posthog = {
			capture: vi.fn(() => {
				throw new Error("offline");
			}),
		};
		const error = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		expect(() => trackAppLockEnabled(posthog, 60_000)).not.toThrow();
		error.mockRestore();
	});
});
