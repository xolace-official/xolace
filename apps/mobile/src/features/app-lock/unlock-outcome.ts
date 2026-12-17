import type { LocalAuthenticationResult } from "expo-local-authentication";
import type { UnlockResult } from "@/features/app-lock/app-lock-types";

/**
 * What a system prompt's outcome means for the lock. Both platforms' error codes:
 * iOS says `passcode_not_set` or `not_enrolled` for a phone with nothing to unlock it;
 * Android says `not_available` (no biometric hardware or no screen lock) or
 * `not_enrolled`. A lockout is a failure: the phone still has a way in.
 */
export function unlockResultOf(
	outcome: LocalAuthenticationResult
): UnlockResult {
	if (outcome.success) {
		return "success";
	}
	switch (outcome.error) {
		case "user_cancel":
		case "app_cancel":
		case "system_cancel":
		case "user_fallback":
			return "cancelled";
		case "passcode_not_set":
		case "not_enrolled":
		case "not_available":
			return "no_passcode";
		default:
			return "failed";
	}
}
