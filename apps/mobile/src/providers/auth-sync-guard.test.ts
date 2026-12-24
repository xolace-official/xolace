import { describe, expect, it, vi } from "vitest";
import { desyncRecovery } from "./auth-sync-guard";
import {
	getReauthEpoch,
	requestConvexReauth,
	sessionIdWithEpoch,
	subscribeEpoch,
} from "./use-resilient-clerk-auth";

const auth = vi.hoisted(() => ({
	captureMessage: vi.fn(),
	clerk: {} as Record<string, unknown>,
	convex: {} as Record<string, unknown>,
}));
vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("@clerk/expo", () => ({ useAuth: () => auth.clerk }));
vi.mock("@sentry/react-native", () => ({
	captureException: () => undefined,
	captureMessage: auth.captureMessage,
}));
vi.mock("convex/react", () => ({ useConvexAuth: () => auth.convex }));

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
