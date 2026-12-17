import { describe, expect, it, vi } from "vitest";

import { desyncRecovery } from "./auth-sync-guard";
import {
	getReauthEpoch,
	requestConvexReauth,
	sessionIdWithEpoch,
	subscribeEpoch,
} from "./use-resilient-clerk-auth";

vi.mock("@clerk/expo", () => ({ useAuth: () => ({}) }));
vi.mock("@sentry/react-native", () => ({
	captureException: () => undefined,
	captureMessage: () => undefined,
}));
vi.mock("convex/react", () => ({ useConvexAuth: () => ({}) }));

describe("desyncRecovery", () => {
	it("forces a re-auth while a token still mints", () => {
		expect(
			desyncRecovery({ attempt: 0, threw: false, token: "jwt" }).action
		).toBe("reauth");
		expect(
			desyncRecovery({ attempt: 1, threw: false, token: "jwt" }).action
		).toBe("reauth");
	});

	it("signs out once the forced re-auths are spent", () => {
		expect(
			desyncRecovery({ attempt: 2, threw: false, token: "jwt" }).action
		).toBe("signout");
	});

	it("signs out when nothing can mint", () => {
		expect(
			desyncRecovery({ attempt: 0, threw: false, token: null }).action
		).toBe("signout");
		expect(
			desyncRecovery({ attempt: 0, threw: true, token: null }).action
		).toBe("signout");
	});
});

describe("reauth nonce", () => {
	it("reports Clerk sessionId untouched before any recovery", () => {
		expect(sessionIdWithEpoch("sess_a", 0)).toBe("sess_a");
		expect(sessionIdWithEpoch(null, 0)).toBe(null);
	});

	it("changes the reported sessionId on every request", () => {
		const before = getReauthEpoch();
		const seen = new Set<unknown>();
		const listener = vi.fn();
		const unsubscribe = subscribeEpoch(listener);

		for (let i = 0; i < 2; i++) {
			requestConvexReauth();
			seen.add(sessionIdWithEpoch("sess_a", getReauthEpoch()));
		}
		unsubscribe();

		expect(getReauthEpoch()).toBe(before + 2);
		expect(seen.size).toBe(2);
		expect(listener).toHaveBeenCalledTimes(2);
		expect([...seen].every((id) => id !== "sess_a")).toBe(true);
	});
});
