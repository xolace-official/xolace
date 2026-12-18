/**
 * The keyboard beneath the lock: closed while covered, and on iOS also as the app goes
 * inactive with the lock on, since iOS draws its keyboard above the app switcher's blur.
 * The typed text stays: only the keyboard closes.
 */
import { Platform } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useKeyboardAway } from "./use-keyboard-away";

const phone = vi.hoisted(() => ({
	dismiss: vi.fn(),
	listeners: new Set<(next: string) => void>(),
}));
vi.mock("react-native", () => ({
	AppState: {
		addEventListener: (_: string, listener: (next: string) => void) => {
			phone.listeners.add(listener);
			return { remove: () => phone.listeners.delete(listener) };
		},
	},
	Keyboard: { dismiss: phone.dismiss },
	Platform: { OS: "ios" },
}));

const goTo = (state: string) => {
	for (const listener of phone.listeners) {
		listener(state);
	}
};

interface Lock {
	covered: boolean;
	on: boolean;
}
const mount = (lock: Lock) => renderHook(useKeyboardAway, lock);

afterEach(() => {
	(Platform as { OS: string }).OS = "ios";
	phone.listeners.clear();
	vi.clearAllMocks();
});

describe("useKeyboardAway", () => {
	it("closes the keyboard when the cover goes up, and on every return while covered", () => {
		const hook = mount({ covered: true, on: true });
		expect(phone.dismiss).toHaveBeenCalledOnce();
		goTo("active");
		expect(phone.dismiss).toHaveBeenCalledTimes(2);
		hook.unmount();
	});

	it("on iOS, closes it as the app goes inactive with the lock on, so the app switcher shows none", () => {
		const hook = mount({ covered: false, on: true });
		expect(phone.dismiss).not.toHaveBeenCalled();
		goTo("inactive");
		expect(phone.dismiss).toHaveBeenCalledOnce();
		goTo("active");
		expect(phone.dismiss).toHaveBeenCalledOnce();
		expect(phone.listeners.size).toBe(1);
		hook.unmount();
		expect(phone.listeners.size).toBe(0);
	});

	it("leaves the keyboard alone with the lock off", () => {
		const hook = mount({ covered: false, on: false });
		goTo("inactive");
		goTo("active");
		expect(phone.dismiss).not.toHaveBeenCalled();
		expect(phone.listeners.size).toBe(0);
		hook.unmount();
	});

	it("on Android, leaves it open as the app goes inactive: its recents preview is blocked instead", () => {
		(Platform as { OS: string }).OS = "android";
		const hook = mount({ covered: false, on: true });
		goTo("inactive");
		expect(phone.dismiss).not.toHaveBeenCalled();
		hook.unmount();
	});
});
