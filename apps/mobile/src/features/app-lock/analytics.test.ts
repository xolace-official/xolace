import { describe, expect, it } from "vitest";
import { allowlisted } from "./analytics";

describe("app lock events (#1138)", () => {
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

	it("drops a timeout that isn't one of the choices", () => {
		const unknown = { timeout: "90_seconds" } as unknown as Parameters<
			typeof allowlisted<"app_lock_timeout_changed">
		>[1];
		expect(allowlisted("app_lock_timeout_changed", unknown)).toEqual({});
		expect(allowlisted("app_lock_enabled", { timeout: "immediately" })).toEqual(
			{ timeout: "immediately" }
		);
	});
});
