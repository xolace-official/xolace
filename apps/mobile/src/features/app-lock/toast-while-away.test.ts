/**
 * A toast sent while the app is away with the lock on, through the real toast, notice and lock: a
 * tapped notification can reach JS before the return locks the app (#1420).
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { holdToasts, toast, toastChannel } from "@/components/shared/toast";
import { NOTICE_MS, showWaits } from "@/lib/connect-notice";
import { appLockStep, initialAppLock } from "./app-lock-model";
import type { AppLockEvent } from "./app-lock-types";
import { appLockView } from "./app-lock-view";
import { holdBeneath } from "./use-hold-beneath";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
const said = vi.hoisted(() => {
	vi.resetModules();
	return vi.fn();
});
afterAll(() => {
	vi.resetModules();
});

vi.mock("react-native", () => ({
	AccessibilityInfo: { announceForAccessibility: said },
	Pressable: () => null,
	View: () => null,
}));
vi.mock("react-native-reanimated", () => {
	const fade = { duration: () => fade, reduceMotion: () => fade };
	return { FadeIn: fade, FadeOut: fade, ReduceMotion: {} };
});
vi.mock("heroui-native", () => ({ Toast: () => null }));
vi.mock("@/components/shared/app-text", () => ({ AppText: () => null }));
vi.mock("@/design/springs", () => ({ REDUCED_FADE_MS: 1 }));
vi.mock("@/lib/haptics", () => ({ playErrorNotice: vi.fn() }));
vi.mock("@/lib/screen-privacy/screen-privacy", () => ({ followLock: vi.fn() }));
vi.mock("@/lib/storage/unified-storage", () => ({
	zustandJSONStorage: { getItem: () => null, setItem: vi.fn() },
}));
vi.mock("@/lib/landing", () => ({ goHome: vi.fn() }));
vi.mock("expo-router", () => ({ router: {} }));

const SPOKEN = "There's an answer in Connect. It's there when you're ready.";
const MINUTE = 60_000;
/** What is on the screen now. */
let shown = 0;
const manager = {
	hide: () => {
		shown = 0;
	},
	show: () => {
		shown = 1;
	},
};

let lock = initialAppLock(true, { signedInNow: true });
const step = (event: AppLockEvent) => {
	lock = appLockStep(lock, event);
	holdBeneath(appLockView(lock));
	return lock.status;
};
const go = (state: "active" | "background", at: number) =>
	step({ at, state, steady: at, type: "app-state" });
const unlock = (at: number) => {
	step({ purpose: "unlock", type: "unlock-started" });
	const { generation } = lock;
	return step({
		at,
		generation,
		result: "success",
		steady: at,
		type: "unlock-result",
	});
};

beforeEach(() => {
	vi.useFakeTimers();
	said.mockClear();
	shown = 0;
	toastChannel.attach({ manager, reduced: false } as never);
	lock = initialAppLock(true, { signedInNow: true });
	step({ enabled: true, timeoutMs: MINUTE, type: "setting-loaded" });
});
afterEach(() => {
	holdToasts({ covered: false, held: false });
	toastChannel.detach();
	toastChannel.drop();
	// Past the last notice.
	vi.advanceTimersByTime(NOTICE_MS);
	vi.useRealTimers();
});

it("shows the notice after the unlock, when the tap came before a return that locks", () => {
	go("background", 0);
	showWaits("answer", { silent: false });
	expect(go("active", MINUTE * 2)).toBe("locked");
	expect(shown).toBe(0);
	expect(said).not.toHaveBeenCalled();
	expect(unlock(MINUTE * 2)).toBe("unlocked");
	expect(shown).toBe(1);
	expect(said).toHaveBeenCalledExactlyOnceWith(SPOKEN);
});

it("shows it at once on a return that doesn't lock", () => {
	go("background", 0);
	showWaits("answer", { silent: false });
	expect(go("active", 10)).toBe("unlocked");
	expect(shown).toBe(1);
});

it("counts a tap while away, though the last notice went only a moment ago", () => {
	showWaits("answer", { silent: false });
	go("background", 0);
	showWaits("answer", { silent: false });
	go("active", MINUTE * 2);
	expect(shown).toBe(0);
	unlock(MINUTE * 2);
	expect(shown).toBe(1);
});

it("leaves a toast already up, such as an Undo, for a return that doesn't lock", () => {
	toast("Deleted", { action: { label: "Undo", onPress: vi.fn() } });
	go("background", 0);
	expect(shown).toBe(1);
	go("active", 10);
	expect(shown).toBe(1);
	go("background", 20);
	go("active", MINUTE * 2);
	expect(shown).toBe(0);
});

it("shows a silent toast without reading it out", () => {
	toast("Deleted", { silent: true });
	expect(shown).toBe(1);
	expect(said).not.toHaveBeenCalled();
	toast("Deleted");
	expect(said).toHaveBeenCalledOnce();
});
