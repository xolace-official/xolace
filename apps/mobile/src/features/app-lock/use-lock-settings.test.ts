/**
 * The App lock settings through the data hook, on fake phone calls: what is saved, the
 * three PostHog events, and that changing the timeout never prompts (#1138). Unlocking
 * sends no event.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { UnlockResult } from "./app-lock-types";

const phone = vi.hoisted(() => ({
	authenticate: vi.fn(),
	canAuthenticate: vi.fn(),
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
	canAuthenticate: phone.canAuthenticate,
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

const settle = () => act(() => Promise.resolve());

/** Starts an action and lets it render; the returned call waits for it to finish. */
async function start(run: () => unknown) {
	let pending: Promise<unknown> = Promise.resolve();
	await act(() => {
		// The actions are typed as returning nothing, but they're async.
		pending = Promise.resolve(run());
		return Promise.resolve();
	});
	return () => pending;
}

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

/** Saves that wait to be answered, in the order they were made. */
function savesAnsweredByHand() {
	const saves: Array<{ done: () => void; fail: () => void }> = [];
	phone.saveSetting.mockImplementation(
		() =>
			new Promise<void>((resolve, reject) => {
				saves.push({ done: resolve, fail: () => reject(new Error("busy")) });
			})
	);
	return saves;
}

/** Signed in, the lock on (at a minute unless told), unlocked by the first prompt. */
async function unlockedApp(timeoutMs = 60_000) {
	const answers = promptsAnsweredByHand();
	phone.canAuthenticate.mockResolvedValue(true);
	phone.readSetting.mockResolvedValue({ enabled: true, timeoutMs });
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

let useAppLockData: typeof import("./use-app-lock").useAppLockData;

/** Files share a worker's modules (`isolate: false`): load the lock fresh, so its mocks apply. */
beforeEach(async () => {
	vi.resetModules();
	({ useAppLockData } = await import("./use-app-lock"));
});

afterEach(() => {
	vi.clearAllMocks();
	phone.listeners.clear();
});

describe("the timeout picker", () => {
	it("shows the stored timeout", async () => {
		const { hook } = await unlockedApp(900_000);
		expect(hook.result().state.timeout).toBe("15_minutes");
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

describe("saves that land late", () => {
	it("a shorter timeout applies at once, before its save lands", async () => {
		const { hook } = await unlockedApp();
		const saves = savesAnsweredByHand();
		const picking = await start(() =>
			hook.result().actions.pickTimeout("immediately")
		);
		await settle();
		expect(hook.result().state.timeout).toBe("immediately");
		await act(async () => saves[0]?.done());
		await act(picking);
		hook.unmount();
	});

	it("a longer timeout applies only once its save lands", async () => {
		const { hook } = await unlockedApp();
		const saves = savesAnsweredByHand();
		const picking = await start(() =>
			hook.result().actions.pickTimeout("1_hour")
		);
		await settle();
		expect(hook.result().state.timeout).toBe("1_minute");
		await act(async () => saves[0]?.done());
		await act(picking);
		expect(hook.result().state.timeout).toBe("1_hour");
		hook.unmount();
	});

	it("a longer timeout whose save fails never applies", async () => {
		const { hook } = await unlockedApp();
		const saves = savesAnsweredByHand();
		const picking = await start(() =>
			hook.result().actions.pickTimeout("1_hour")
		);
		await settle();
		await act(async () => saves[0]?.fail());
		await act(picking);
		expect(hook.result().state.timeout).toBe("1_minute");
		expect(phone.toast).toHaveBeenCalledTimes(1);
		hook.unmount();
	});

	it("picking the current timeout again while a longer one saves keeps the last tap", async () => {
		const { hook } = await unlockedApp();
		const saves = savesAnsweredByHand();
		const longer = await start(() =>
			hook.result().actions.pickTimeout("1_hour")
		);
		const back = await start(() =>
			hook.result().actions.pickTimeout("1_minute")
		);
		await settle();
		await act(async () => saves[0]?.done());
		await act(async () => saves[1]?.done());
		await act(() => Promise.all([longer(), back()]));
		expect(hook.result().state.timeout).toBe("1_minute");
		expect(phone.saveSetting).toHaveBeenLastCalledWith("user_a", {
			enabled: true,
			timeoutMs: 60_000,
		});
		hook.unmount();
	});

	it("a failed pick that a later pick replaced shows no toast and keeps the later one", async () => {
		const { hook } = await unlockedApp(300_000);
		const saves = savesAnsweredByHand();
		const first = await start(() =>
			hook.result().actions.pickTimeout("immediately")
		);
		const second = await start(() =>
			hook.result().actions.pickTimeout("1_minute")
		);
		await settle();
		await act(async () => saves[0]?.fail());
		await act(async () => saves[1]?.done());
		await act(() => Promise.all([first(), second()]));
		expect(phone.toast).not.toHaveBeenCalled();
		expect(hook.result().state.timeout).toBe("1_minute");
		expect(phone.capture.mock.calls).toEqual([
			["app_lock_timeout_changed", { timeout: "1_minute" }],
		]);
		hook.unmount();
	});

	it("when both picks fail, it goes back to what the phone holds", async () => {
		const { hook } = await unlockedApp(300_000);
		const saves = savesAnsweredByHand();
		const first = await start(() =>
			hook.result().actions.pickTimeout("immediately")
		);
		const second = await start(() =>
			hook.result().actions.pickTimeout("1_hour")
		);
		await settle();
		await act(async () => saves[0]?.fail());
		await act(async () => saves[1]?.fail());
		await act(() => Promise.all([first(), second()]));
		expect(hook.result().state.timeout).toBe("5_minutes");
		expect(phone.toast).toHaveBeenCalledTimes(1);
		hook.unmount();
	});

	it("a failed pick behind a turn-off that saved shows no toast", async () => {
		const { hook } = await unlockedApp();
		phone.canAuthenticate.mockResolvedValue(false);
		const saves = savesAnsweredByHand();
		const picking = await start(() =>
			hook.result().actions.pickTimeout("immediately")
		);
		const off = await start(() => hook.result().actions.disable());
		await settle();
		await act(async () => saves[0]?.fail());
		await act(async () => saves[1]?.done());
		await act(() => Promise.all([picking(), off()]));
		expect(phone.toast).not.toHaveBeenCalled();
		expect(hook.result().state.status).toBe("off");
		hook.unmount();
	});

	it("a failed pick behind a tighter one that saved goes back to the tighter one", async () => {
		const { hook } = await unlockedApp(900_000);
		const saves = savesAnsweredByHand();
		const tightening = await start(() =>
			hook.result().actions.pickTimeout("5_minutes")
		);
		const loosening = await start(() =>
			hook.result().actions.pickTimeout("1_hour")
		);
		await act(async () => saves[0]?.done());
		await act(async () => saves[1]?.fail());
		await act(() => Promise.all([tightening(), loosening()]));
		expect(hook.result().state.timeout).toBe("5_minutes");
		expect(phone.toast).toHaveBeenCalledTimes(1);
		hook.unmount();
	});

	it("a pick wins over a read of the setting that was already under way", async () => {
		// The read at launch fails, and so does the one after the unlock.
		phone.readSetting
			.mockRejectedValueOnce(new Error("locked keychain"))
			.mockRejectedValueOnce(new Error("locked keychain"));
		const { hook } = await unlockedApp();
		expect(phone.readSetting).toHaveBeenCalledTimes(2);
		let answerRead: (value: unknown) => void = () => undefined;
		phone.readSetting.mockImplementation(
			() =>
				new Promise((resolve) => {
					answerRead = resolve;
				})
		);
		for (const listener of phone.listeners) {
			listener("active");
		}
		await settle();
		await act(() => hook.result().actions.pickTimeout("immediately"));
		await act(async () => answerRead({ enabled: true, timeoutMs: 60_000 }));
		expect(hook.result().state.timeout).toBe("immediately");
		hook.unmount();
	});
});

describe("turning the lock on and off", () => {
	it("a double tap on the switch saves and sends once", async () => {
		phone.canAuthenticate.mockResolvedValue(true);
		phone.readSetting.mockResolvedValue({ enabled: false, timeoutMs: 60_000 });
		phone.saveSetting.mockResolvedValue(undefined);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		await act(() =>
			Promise.all([
				hook.result().actions.enable(),
				hook.result().actions.enable(),
			])
		);
		expect(phone.saveSetting).toHaveBeenCalledTimes(1);
		expect(events()).toEqual(["app_lock_enabled"]);
		hook.unmount();
	});

	it("on a phone with no passcode, a double tap off sends app_lock_disabled once", async () => {
		const { hook } = await unlockedApp();
		phone.canAuthenticate.mockResolvedValue(false);
		await act(() =>
			Promise.all([
				hook.result().actions.disable(),
				hook.result().actions.disable(),
			])
		);
		expect(hook.result().state.status).toBe("off");
		expect(phone.saveSetting).toHaveBeenCalledTimes(1);
		expect(events()).toEqual(["app_lock_disabled"]);
		hook.unmount();
	});

	it("sends app_lock_enabled with the timeout it starts on", async () => {
		phone.canAuthenticate.mockResolvedValue(true);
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
		phone.canAuthenticate.mockResolvedValue(true);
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

/** Sets both clocks the hook reads (`Moment`) to `ms`. */
function clockAt(ms: number) {
	vi.spyOn(Date, "now").mockReturnValue(ms);
	vi.spyOn(performance, "now").mockReturnValue(ms);
}

function appGoes(next: "active" | "background") {
	for (const listener of phone.listeners) {
		listener(next);
	}
}

describe("a turn-off whose save fails after the app left", () => {
	afterEach(() => vi.restoreAllMocks());

	async function turnedOffWithSavePending() {
		const { answers, hook } = await unlockedApp(60_000);
		const saves = savesAnsweredByHand();
		clockAt(1_000_000);
		await act(() => hook.result().actions.disable());
		await act(async () => answers[1]?.("success"));
		expect(hook.result().state.status).toBe("off");
		return { hook, saves };
	}

	it("locks on return when the time away reached the timeout", async () => {
		const { hook, saves } = await turnedOffWithSavePending();
		await act(async () => appGoes("background"));
		await act(async () => saves[0]?.fail());
		expect(hook.result().state.on).toBe(true);
		clockAt(1_000_000 + 120_000);
		await act(async () => appGoes("active"));
		expect(hook.result().state.status).toBe("locked");
		hook.unmount();
	});

	it("locks at once when the app was already back after the timeout", async () => {
		const { hook, saves } = await turnedOffWithSavePending();
		await act(async () => appGoes("background"));
		clockAt(1_000_000 + 120_000);
		await act(async () => appGoes("active"));
		await act(async () => saves[0]?.fail());
		expect(hook.result().state.status).toBe("locked");
		hook.unmount();
	});

	it("stays unlocked after a short absence", async () => {
		const { hook, saves } = await turnedOffWithSavePending();
		await act(async () => appGoes("background"));
		clockAt(1_000_000 + 10_000);
		await act(async () => appGoes("active"));
		await act(async () => saves[0]?.fail());
		expect(hook.result().state.status).toBe("unlocked");
		hook.unmount();
	});
});

describe("a save that fails after the account changed", () => {
	const settingFor = (settings: Record<string, object>) =>
		phone.readSetting.mockImplementation((userId: string) =>
			Promise.resolve(settings[userId])
		);

	async function switchToUnlocked(
		hook: ReturnType<typeof renderHook<{ userId: string }, unknown>>,
		answers: Array<(result: UnlockResult) => void>
	) {
		await act(async () => hook.rerender({ userId: "user_b" }));
		await settle();
		await act(async () => answers.at(-1)?.("success"));
	}

	it("a failed turn-on for the last account leaves this one's lock on", async () => {
		const answers = promptsAnsweredByHand();
		phone.canAuthenticate.mockResolvedValue(true);
		settingFor({
			user_a: { enabled: false, timeoutMs: 60_000 },
			user_b: { enabled: true, timeoutMs: 60_000 },
		});
		const saves = savesAnsweredByHand();
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{
				userId: "user_a",
			}
		);
		await settle();
		const enabling = await start(() => hook.result().actions.enable());
		await switchToUnlocked(hook, answers);
		expect(hook.result().state.status).toBe("unlocked");
		await act(async () => saves[0]?.fail());
		await act(() => enabling());
		expect(hook.result().state.on).toBe(true);
		expect(phone.toast).not.toHaveBeenCalled();
		expect(events()).toEqual([]);
		hook.unmount();
	});

	it("a failed pick for the last account leaves this one's timeout", async () => {
		const { answers, hook } = await unlockedApp(60_000);
		settingFor({ user_b: { enabled: true, timeoutMs: 900_000 } });
		const saves = savesAnsweredByHand();
		const picking = await start(() =>
			hook.result().actions.pickTimeout("1_hour")
		);
		await switchToUnlocked(hook, answers);
		await act(async () => saves[0]?.fail());
		await act(() => picking());
		expect(hook.result().state.timeout).toBe("15_minutes");
		expect(phone.toast).not.toHaveBeenCalled();
		hook.unmount();
	});

	it("a pick the last account left pending doesn't stop this one picking it", async () => {
		const { answers, hook } = await unlockedApp(60_000);
		settingFor({ user_b: { enabled: true, timeoutMs: 60_000 } });
		const saves = savesAnsweredByHand();
		await start(() => hook.result().actions.pickTimeout("1_hour"));
		await switchToUnlocked(hook, answers);
		await start(() => hook.result().actions.pickTimeout("1_hour"));
		await act(async () => saves[0]?.done());
		await settle();
		expect(phone.saveSetting).toHaveBeenLastCalledWith("user_b", {
			enabled: true,
			timeoutMs: 3_600_000,
		});
		hook.unmount();
	});
});

describe("a read for an account that comes back while its save runs", () => {
	it("waits for the save, so a late turn-on reads as on", async () => {
		const answers = promptsAnsweredByHand();
		phone.canAuthenticate.mockResolvedValue(true);
		const held: Record<string, { enabled: boolean; timeoutMs: number }> = {
			user_a: { enabled: false, timeoutMs: 60_000 },
			user_b: { enabled: true, timeoutMs: 60_000 },
		};
		phone.readSetting.mockImplementation((userId: string) =>
			Promise.resolve(held[userId])
		);
		const lands: Array<() => void> = [];
		phone.saveSetting.mockImplementation(
			(userId: string, setting: { enabled: boolean; timeoutMs: number }) =>
				new Promise<void>((resolve) => {
					lands.push(() => {
						held[userId] = setting;
						resolve();
					});
				})
		);
		const hook = renderHook(
			(p: { userId: string }) => useAppLockData(p.userId),
			{ userId: "user_a" }
		);
		await settle();
		const enabling = await start(() => hook.result().actions.enable());
		await act(async () => hook.rerender({ userId: "user_b" }));
		await settle();
		await act(async () => answers.at(-1)?.("success"));
		await act(async () => hook.rerender({ userId: "user_a" }));
		await settle();
		await act(async () => lands[0]?.());
		await act(() => enabling());
		await settle();
		expect(hook.result().state.on).toBe(true);
		hook.unmount();
	});
});
