import type { LocalAuthenticationError } from "expo-local-authentication";
import { describe, expect, it } from "vitest";
import { unlockResultOf } from "./unlock-outcome";

const failure = (error: LocalAuthenticationError) =>
	unlockResultOf({ error, success: false });

describe("a system prompt's outcome", () => {
	it("unlocks on success", () => {
		expect(unlockResultOf({ success: true })).toBe("success");
	});

	it.each([
		"user_cancel",
		"app_cancel",
		"system_cancel",
		"user_fallback",
	] as const)("treats %s as a cancel", (error) => {
		expect(failure(error)).toBe("cancelled");
	});

	it.each([
		["iOS", "passcode_not_set"],
		["iOS and Android", "not_enrolled"],
		["Android", "not_available"],
	] as const)("on %s, says to set a passcode for %s", (_platform, error) => {
		expect(failure(error)).toBe("no_passcode");
	});

	it.each(["lockout", "authentication_failed", "timeout", "unknown"] as const)(
		"treats %s as a failure",
		(error) => {
			expect(failure(error)).toBe("failed");
		}
	);
});
