import type { LocalAuthenticationError } from "expo-local-authentication";
import { describe, expect, it } from "vitest";
import { unlockResultOf } from "./unlock-outcome";

const failure = (error: LocalAuthenticationError) =>
	unlockResultOf({ error, success: false });

describe("a system prompt's outcome", () => {
	it("unlocks on success", () => {
		expect(unlockResultOf({ success: true })).toBe("success");
	});

	it.each(["lockout", "authentication_failed", "timeout", "unknown"] as const)(
		"treats %s as a failure",
		(error) => {
			expect(failure(error)).toBe("failed");
		}
	);
});
