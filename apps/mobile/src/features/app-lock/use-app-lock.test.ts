/**
 * The data hook's own wiring, on fake phone calls: an account switch drops the old
 * account's prompt result, and a setting that couldn't be read is read again on a
 * return to the app and after an unlock. The rules themselves are in the model's tests.
 */
import { act } from "react";
import { Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { UnlockResult } from "./app-lock-types";

const phone = vi.hoisted(() => ({
	authenticate: vi.fn(),
	available: vi.fn(() => Promise.resolve(true)),
	dropHeldToast: vi.fn(),
	dropRoute: vi.fn(),
	followLock: vi.fn(),
	holdNavigation: vi.fn(),
	holdToasts: vi.fn(),
	listeners: new Set<(next: string) => void>(),
	quiet: vi.fn(),
	readSetting: vi.fn(),
	remember: vi.fn(),
	saveSetting: vi.fn(),
}));

vi.mock("react-native", () => ({
	AppState: {
		addEventListener: (_: string, listener: (next: string) => void) => {
			phone.listeners.add(listener);
			return { remove: () => phone.listeners.delete(listener) };
		},
		currentState: "active",
	},
	Platform: { OS: "ios" },
}));
vi.mock("./device-lock", () => ({
	authenticate: phone.authenticate,
	canAuthenticate: phone.available,
	PROMPT_LEAVES_APP: false,
	readSetting: phone.readSetting,
	saveSetting: phone.saveSetting,
}));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: vi.fn() }),
}));
vi.mock("@/lib/announce", () => ({ quietAnnouncements: phone.quiet }));
vi.mock("@/lib/navigation-gate", () => ({
	dropRoute: phone.dropRoute,
	holdNavigation: phone.holdNavigation,
	rememberLockAtLaunch: phone.remember,
}));
vi.mock("@/lib/screen-privacy/screen-privacy", () => ({
	followLock: phone.followLock,
}));
vi.mock("@/components/shared/toast", () => ({
	dropHeldToast: phone.dropHeldToast,
	holdToasts: phone.holdToasts,
	toast: vi.fn(),
}));

/** Each prompt waits until the test answers it. */
function promptsAnsweredByHand() {
	const answers: Array<(result: UnlockResult) => void> = [];
	phone.authenticate.mockImplementation(
		() =>
			new Promise<UnlockResult>((resolve) => {
				answers.push(resolve);
			})
	);
	return answers;
}

const ON = { enabled: true, timeoutMs: 60_000 };

const settle = () => act(async () => {});

let useAppLockData: typeof import("./use-app-lock").useAppLockData;

/** Files share a worker's modules (`isolate: false`): load the lock fresh, so its mocks apply. */
beforeEach(async () => {
	vi.resetModules();
	({ useAppLockData } = await import("./use-app-lock"));
});

afterEach(() => {
	(Platform as { OS: string }).OS = "ios";
	vi.clearAllMocks();
	phone.listeners.clear();
});

describe("useAppLockData after an account switch", () => {
	it("drops the old account's unlock, so the new account stays locked", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{
				userId: "user_a",
			}
		);
		await settle();
		expect(answers).toHaveLength(1);

		hook.rerender({ userId: "user_b" });
		await settle();
		expect(answers).toHaveLength(2);

		await act(async () => answers[0]?.("success"));
		expect(hook.result().state).toMatchObject({
			covered: true,
			status: "locked",
			unlocking: true,
		});

		await act(async () => answers[1]?.("success"));
		expect(hook.result().state.status).toBe("unlocked");
		hook.unmount();
	});

	it("drops the old account's turn-off, so nothing is saved for it", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{
				userId: "user_a",
			}
		);
		await settle();
		await act(async () => answers[0]?.("success"));
		await act(() => hook.result().actions.disable());
		expect(answers).toHaveLength(2);

		hook.rerender({ userId: "user_b" });
		await settle();
		await act(async () => answers[1]?.("success"));
		expect(phone.saveSetting).not.toHaveBeenCalled();
		expect(hook.result().state).toMatchObject({ on: true, status: "locked" });
		hook.unmount();
	});
});

describe("useAppLockData with a setting it couldn't read", () => {
	it("reads it again on a return to the app and after an unlock, then stops", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockRejectedValue(new Error("keychain busy"));
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{
				userId: "user_a",
			}
		);
		await settle();
		expect(phone.readSetting).toHaveBeenCalledTimes(1);
		expect(hook.result().state.status).toBe("locked");

		await act(async () => {
			for (const listener of phone.listeners) {
				listener("active");
			}
		});
		expect(phone.readSetting).toHaveBeenCalledTimes(2);

		phone.readSetting.mockResolvedValue(ON);
		await act(async () => answers[0]?.("success"));
		expect(phone.readSetting).toHaveBeenCalledTimes(3);
		expect(hook.result().state.status).toBe("unlocked");

		await act(async () => {
			for (const listener of phone.listeners) {
				listener("active");
			}
		});
		expect(phone.readSetting).toHaveBeenCalledTimes(3);
		hook.unmount();
	});
});

describe("useAppLockData and what's beneath", () => {
	it("holds toasts and navigation and quiets announcements while covered, and lets all go on unlock", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		expect(phone.holdToasts).toHaveBeenLastCalledWith(true);
		expect(phone.quiet).toHaveBeenLastCalledWith(true);
		expect(phone.holdNavigation).toHaveBeenLastCalledWith(true);

		await act(async () => answers[0]?.("success"));
		expect(phone.holdToasts).toHaveBeenLastCalledWith(false);
		expect(phone.quiet).toHaveBeenLastCalledWith(false);
		expect(phone.holdNavigation).toHaveBeenLastCalledWith(false);
		hook.unmount();
	});

	it("holds toasts and navigation the moment it locks on a return, before the next render", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const now = vi.spyOn(Date, "now").mockReturnValue(0);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		await act(async () => answers[0]?.("success"));
		expect(phone.holdToasts).toHaveBeenLastCalledWith(false);

		const backAt = (state: string) => {
			for (const listener of phone.listeners) {
				listener(state);
			}
		};
		await act(async () => backAt("background"));
		now.mockReturnValue(ON.timeoutMs + 1);
		await act(async () => {
			backAt("active");
			expect(phone.holdToasts).toHaveBeenLastCalledWith(true);
			expect(phone.quiet).toHaveBeenLastCalledWith(true);
			expect(phone.holdNavigation).toHaveBeenLastCalledWith(true);
		});
		expect(hook.result().state.status).toBe("locked");
		now.mockRestore();
		hook.unmount();
	});

	/** Signed in with the lock on, unlocked, then away past the timeout. */
	async function awayPastTimeout() {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const now = vi.spyOn(Date, "now").mockReturnValue(0);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		expect(phone.followLock).not.toHaveBeenCalledWith(
			expect.objectContaining({ blocksCapture: true })
		);
		await act(async () => answers[0]?.("success"));
		expect(phone.followLock).toHaveBeenLastCalledWith(BLOCKING);
		await act(async () => goTo("background"));
		expect(phone.followLock).toHaveBeenLastCalledWith(BLOCKING);
		now.mockReturnValue(ON.timeoutMs + 1);
		return { hook, now };
	}

	const BLOCKING = { blocksCapture: true, blursSwitcher: true };
	const COVERED = { blocksCapture: false, blursSwitcher: true };
	const goTo = (state: string) => {
		for (const listener of phone.listeners) {
			listener(state);
		}
	};

	it("on Android, lets go of capture blocks the moment a return locks, before the cover's window opens", async () => {
		(Platform as { OS: string }).OS = "android";
		const { hook, now } = await awayPastTimeout();
		await act(async () => {
			goTo("active");
			expect(phone.followLock).toHaveBeenLastCalledWith(COVERED);
		});
		now.mockRestore();
		hook.unmount();
		expect(phone.followLock).toHaveBeenLastCalledWith({
			blocksCapture: false,
			blursSwitcher: false,
		});
	});

	it("on iOS, keeps capture blocked on a return that locks until the cover has rendered", async () => {
		const { hook, now } = await awayPastTimeout();
		await act(async () => {
			goTo("active");
			expect(phone.followLock).toHaveBeenLastCalledWith(BLOCKING);
		});
		expect(phone.followLock).toHaveBeenLastCalledWith(COVERED);
		now.mockRestore();
		hook.unmount();
	});

	it("asks for the blocks again on every return that doesn't lock, so a failed one is retried", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		await act(async () => answers[0]?.("success"));
		await act(async () => goTo("inactive"));
		phone.followLock.mockClear();
		await act(async () => goTo("active"));
		expect(phone.followLock).toHaveBeenCalledWith(BLOCKING);
		hook.unmount();
	});

	it("holds navigation from the background with the lock on, and lets go on a return that doesn't lock", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const now = vi.spyOn(Date, "now").mockReturnValue(0);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		await act(async () => answers[0]?.("success"));
		const goTo = (state: string) => {
			for (const listener of phone.listeners) {
				listener(state);
			}
		};
		await act(async () => goTo("background"));
		// A link can reach JS before "active": it must already wait.
		expect(phone.holdNavigation).toHaveBeenLastCalledWith(true);
		expect(phone.holdToasts).toHaveBeenLastCalledWith(false);
		now.mockReturnValue(ON.timeoutMs / 2);
		await act(async () => goTo("active"));
		expect(phone.holdNavigation).toHaveBeenLastCalledWith(false);
		expect(hook.result().state.status).toBe("unlocked");
		now.mockRestore();
		hook.unmount();
	});

	it("still checks the phone on an active return when the route that waited throws", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const now = vi.spyOn(Date, "now").mockReturnValue(0);
		const quiet = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		await act(async () => answers[0]?.("success"));
		const goTo = (state: string) => {
			for (const listener of phone.listeners) {
				listener(state);
			}
		};
		await act(async () => goTo("background"));
		const checks = phone.available.mock.calls.length;
		phone.holdNavigation.mockImplementationOnce(() => {
			throw new Error("replay failed");
		});
		now.mockReturnValue(ON.timeoutMs / 2);
		await act(async () => goTo("active"));
		expect(phone.available.mock.calls.length).toBeGreaterThan(checks);
		expect(quiet).toHaveBeenCalled();
		quiet.mockRestore();
		now.mockRestore();
		hook.unmount();
	});

	it("unlocks through the prompt even when the route that waited throws as it opens", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const quiet = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		phone.holdNavigation.mockImplementationOnce(() => {
			throw new Error("replay failed");
		});
		await act(async () => answers[0]?.("success"));
		expect(hook.result().state.covered).toBe(false);
		expect(phone.holdToasts).toHaveBeenLastCalledWith(false);
		expect(quiet).toHaveBeenCalled();
		quiet.mockRestore();
		hook.unmount();
	});

	it("drops the waiting toast and route when the signed-in app unmounts while covered", async () => {
		promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		expect(hook.result().state.covered).toBe(true);
		hook.unmount();
		expect(phone.dropHeldToast).toHaveBeenCalledTimes(1);
		const dropped = phone.dropHeldToast.mock.invocationCallOrder[0] ?? 0;
		const released = phone.holdToasts.mock.invocationCallOrder.at(-1) ?? 0;
		expect(dropped).toBeLessThan(released);
		expect(phone.holdToasts).toHaveBeenLastCalledWith(false);
		expect(phone.dropRoute).toHaveBeenCalledTimes(1);
		const routeDropped = phone.dropRoute.mock.invocationCallOrder[0] ?? 0;
		const letGo = phone.holdNavigation.mock.invocationCallOrder.at(-1) ?? 0;
		expect(routeDropped).toBeLessThan(letGo);
		expect(phone.holdNavigation).toHaveBeenLastCalledWith(false);
	});

	it("drops the waiting toast and route when the account changes in place, before any release", async () => {
		promptsAnsweredByHand();
		// A is locked; B, signed in on the same phone, has the lock off and opens at once.
		phone.readSetting.mockImplementation((userId: string) =>
			Promise.resolve(userId === "user_a" ? ON : { ...ON, enabled: false })
		);
		const hook = renderHook(
			(p: { userId: string | null }) => useAppLockData(p.userId),
			{ userId: "user_a" as string | null }
		);
		await settle();
		expect(hook.result().state.covered).toBe(true);
		expect(phone.dropRoute).not.toHaveBeenCalled();
		hook.rerender({ userId: null });
		await settle();
		expect(phone.dropRoute).toHaveBeenCalledTimes(1);
		expect(phone.dropHeldToast).toHaveBeenCalledTimes(1);
		// A route sent while signed out is dropped too, before B sees anything.
		hook.rerender({ userId: "user_b" });
		await settle();
		expect(phone.dropRoute).toHaveBeenCalledTimes(2);
		expect(phone.dropHeldToast).toHaveBeenCalledTimes(2);
		expect(hook.result().state.covered).toBe(false);

		const released = phone.holdNavigation.mock.calls.findIndex(
			([held]) => !held
		);
		expect(released).toBeGreaterThanOrEqual(0);
		const releasedAt =
			phone.holdNavigation.mock.invocationCallOrder[released] ?? 0;
		const routeDropped =
			phone.dropRoute.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY;
		const toastDropped =
			phone.dropHeldToast.mock.invocationCallOrder[0] ??
			Number.POSITIVE_INFINITY;
		expect(routeDropped).toBeLessThan(releasedAt);
		expect(toastDropped).toBeLessThan(releasedAt);
		hook.unmount();
	});

	it("tells the next launch the lock is on, and keeps it when the signed-in app unmounts", async () => {
		promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue(ON);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		expect(phone.remember).not.toHaveBeenCalled();
		await settle();
		expect(phone.remember).toHaveBeenLastCalledWith(true);
		hook.unmount();
		// An update or an unreachable Xolace unmounts it too: the next cold link stays held.
		expect(phone.remember).toHaveBeenCalledTimes(1);
		expect(phone.remember).toHaveBeenLastCalledWith(true);
	});
});
