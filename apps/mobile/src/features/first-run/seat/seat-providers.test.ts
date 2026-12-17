import { describe, expect, it } from "vitest";
import { seatProviders } from "./seat-providers";

describe("seatProviders", () => {
	it("offers Apple then Google on iOS", () => {
		expect(seatProviders("ios")).toEqual(["apple", "google"]);
	});

	it("offers only Google on Android, where Clerk's native Apple flow throws", () => {
		// Sentry REACT-NATIVE-6E: an Android tap on Apple threw
		// "only available on iOS" from startAppleAuthenticationFlow.
		expect(seatProviders("android")).toEqual(["google"]);
	});
});
