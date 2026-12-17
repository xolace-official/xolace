/**
 * The App lock settings through the data hook, on fake phone calls: what is saved, the
 * three PostHog events, and that changing the timeout never prompts (#1138). Unlocking
 * sends no event.
 */
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { UnlockResult } from "./app-lock-types";
import { useAppLockData } from "./use-app-lock";

const phone = vi.hoisted(() => ({
	authenticate: vi.fn(),
	capture: vi.fn(),
	listeners: new Set<(next: string) => void>(),
	readSetting: vi.fn(),
	saveSetting: vi.fn(),
	toast: vi.fn(),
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
	canAuthenticate: () => Promise.resolve(true),
	PROMPT_LEAVES_APP: false,
	readSetting: phone.readSetting,
	saveSetting: phone.saveSetting,
}));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: phone.capture }),
}));
vi.mock("@/lib/announce", () => ({ quietAnnouncements: vi.fn() }));
vi.mock("@/lib/navigation-gate", () => ({
	dropRoute: vi.fn(),
	holdNavigation: vi.fn(),
	rememberLockAtLaunch: vi.fn(),
}));
vi.mock("@/components/shared/toast", () => ({
	dropHeldToast: vi.fn(),
	holdToasts: vi.fn(),
	toast: phone.toast,
}));

const settle = () => act(async () => {});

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

/** Signed in, the lock on at a minute, unlocked by the first prompt. */
async function unlockedApp() {
	const answers = promptsAnsweredByHand();
	phone.readSetting.mockResolvedValue({ enabled: true, timeoutMs: 60_000 });
	phone.saveSetting.mockResolvedValue(undefined);
	const hook = renderHook((p: { userId: string }) => useAppLockData(p.userId), {
		userId: "user_a",
	});
	await settle();
	await act(async () => answers[0]?.("success"));
	expect(hook.result().state.status).toBe("unlocked");
	return { answers, hook };
}

const events = () => phone.capture.mock.calls.map(([name]) => name);

afterEach(() => {
	vi.clearAllMocks();
	phone.listeners.clear();
});

describe("the timeout picker", () => {
	it("shows the stored timeout, a minute by default", async () => {
		const { hook } = await unlockedApp();
		expect(hook.result().state.timeout).toBe("1_minute");
		hook.unmount();
	});

	it("saves a new timeout and sends it, without a prompt", async () => {
		const { answers, hook } = await unlockedApp();
		await act(() => hook.result().actions.pickTimeout("15_minutes"));
		expect(answers).toHaveLength(1);
		expect(phone.saveSetting).toHaveBeenLastCalledWith("user_a", {
			enabled: true,
			timeoutMs: 900_000,
		});
		expect(hook.result().state).toMatchObject({
			status: "unlocked",
			timeout: "15_minutes",
			unlocking: false,
		});
		expect(phone.capture.mock.calls).toEqual([
			["app_lock_timeout_changed", { timeout: "15_minutes" }],
		]);
		hook.unmount();
	});

	it("picking the timeout it already has saves and sends nothing", async () => {
		const { hook } = await unlockedApp();
		await act(() => hook.result().actions.pickTimeout("1_minute"));
		expect(phone.saveSetting).not.toHaveBeenCalled();
		expect(events()).toEqual([]);
		hook.unmount();
	});

	it("goes back to the old timeout, with a toast and no event, when the save fails", async () => {
		const { hook } = await unlockedApp();
		phone.saveSetting.mockRejectedValueOnce(new Error("keychain busy"));
		await act(() => hook.result().actions.pickTimeout("immediately"));
		expect(hook.result().state.timeout).toBe("1_minute");
		expect(phone.toast).toHaveBeenCalledTimes(1);
		expect(events()).toEqual([]);
		hook.unmount();
	});
});

describe("turning the lock on and off", () => {
	it("sends app_lock_enabled with the timeout it starts on", async () => {
		phone.readSetting.mockResolvedValue({ enabled: false, timeoutMs: 300_000 });
		phone.saveSetting.mockResolvedValue(undefined);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		await act(() => hook.result().actions.enable());
		expect(phone.capture.mock.calls).toEqual([
			["app_lock_enabled", { timeout: "5_minutes" }],
		]);
		hook.unmount();
	});

	it("sends app_lock_disabled only once the prompt confirmed it", async () => {
		const { answers, hook } = await unlockedApp();
		await act(() => hook.result().actions.disable());
		await act(async () => answers[1]?.("cancelled"));
		expect(events()).toEqual([]);
		await act(() => hook.result().actions.disable());
		await act(async () => answers[2]?.("success"));
		expect(hook.result().state.status).toBe("off");
		expect(phone.capture.mock.calls).toEqual([["app_lock_disabled", {}]]);
		hook.unmount();
	});

	it("sends nothing for unlocking, failed or not", async () => {
		const answers = promptsAnsweredByHand();
		phone.readSetting.mockResolvedValue({ enabled: true, timeoutMs: 0 });
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		await act(async () => answers[0]?.("failed"));
		hook.result().actions.unlock();
		await settle();
		await act(async () => answers[1]?.("success"));
		expect(hook.result().state.status).toBe("unlocked");
		expect(phone.capture).not.toHaveBeenCalled();
		hook.unmount();
	});
});
