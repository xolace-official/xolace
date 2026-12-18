import type { AuthProvider } from "../sign-in-flow";

/**
 * The sign-in buttons the seat shows on this OS. Apple only on iOS: Clerk's
 * native Apple flow throws anywhere else, and Android has no browser OAuth
 * set up to fall back on.
 */
export function seatProviders(
	os: string = process.env.EXPO_OS ?? ""
): AuthProvider[] {
	return os === "ios" ? ["apple", "google"] : ["google"];
}
