import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { AuthSyncGuard, desyncRecovery } from "./auth-sync-guard";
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

describe("AuthSyncGuard", () => {
	afterEach(() => {
		vi.useRealTimers();
		auth.captureMessage.mockClear();
	});

	it("drops a fired grace check whose desync cleared while it awaited the token", async () => {
		vi.useFakeTimers();
		let mint: (token: string) => void = () => undefined;
		auth.clerk = {
			getToken: () =>
				new Promise<string>((resolve) => {
					mint = resolve;
				}),
			isSignedIn: true,
			signOut: () => Promise.resolve(),
		};
		auth.convex = { isAuthenticated: false, isLoading: false };
		const tree = renderTree(createElement(AuthSyncGuard));

		vi.advanceTimersByTime(4000);
		auth.convex = { isAuthenticated: true, isLoading: false };
		tree.rerender(createElement(AuthSyncGuard));
		mint("jwt");
		await vi.runAllTimersAsync();

		expect(auth.captureMessage).not.toHaveBeenCalled();
		tree.unmount();
	});
});
