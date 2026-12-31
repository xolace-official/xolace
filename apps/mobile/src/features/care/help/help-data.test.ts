/**
 * What comes late while crisis help is open, through the real toast and announcer: on Android it
 * would cut off a crisis line being read, so it waits until help is closed (#1378).
 */
import { act, createElement, type ReactNode } from "react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast, toastChannel } from "@/components/shared/toast";
import { type RenderedTree, renderTree } from "@/lib/test/mount-hook";
import { COPY } from "./copy";
import { HelpData, useHelpScreen } from "./help-data";
import { lockHelp } from "./panel/lock-help";
import type { HelpOptions } from "./use-help";

const phone = vi.hoisted(() => {
	// Files in a worker share loaded modules, which keep the mocks they loaded with.
	vi.resetModules();
	return {
		/** Whether another screen is over help's route. */
		covered: false as boolean | "no route",
		openURL: vi.fn(),
		said: vi.fn(),
		show: vi.fn(),
	};
});
afterAll(() => {
	vi.resetModules();
});

vi.mock("react-native", () => ({
	AccessibilityInfo: {
		announceForAccessibility: phone.said,
		announceForAccessibilityWithOptions: phone.said,
	},
	Linking: { openURL: phone.openURL },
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
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: vi.fn() }),
}));
vi.mock("expo-router/react-navigation", () => ({
	useIsFocused: () => {
		if (phone.covered === "no route") {
			throw new Error("No route here");
		}
		return !phone.covered;
	},
}));
vi.mock("./detect-country", () => ({ detectCountry: () => "GH" }));
vi.mock("./panel/help-panel", () => ({ HelpPanel: () => null }));

/** Longer than anything waits once help is closed. */
const SOON = 10_000;
const heard = () => phone.said.mock.calls.map(([line]) => line);
const later = () => act(() => vi.advanceTimersByTime(SOON));

let help: RenderedTree;
let reportError: () => void;
const Screen = () => {
	({ reportError } = useHelpScreen().actions);
	return null;
};
const route = (says: HelpOptions["says"] = "toast"): ReactNode =>
	createElement(
		HelpData,
		{ from: undefined, says } as Parameters<typeof HelpData>[0],
		createElement(Screen)
	);

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	phone.covered = false;
	toastChannel.attach({
		manager: { hide: vi.fn(), show: phone.show },
		reduced: false,
	} as never);
});
afterEach(() => {
	help.unmount();
	later();
	toastChannel.detach();
	vi.useRealTimers();
});

it("shows a late toast over help, and reads it once help is closed", () => {
	help = renderTree(route());
	toast("Couldn't save that", { description: "Try again" });
	later();
	expect(phone.show).toHaveBeenCalledOnce();
	expect(heard()).toEqual([]);
	help.unmount();
	later();
	expect(heard()).toEqual(["Couldn't save that. Try again."]);
});

it("reads it once another screen is over help, and waits again once help is back", () => {
	help = renderTree(route());
	toast("Couldn't save that.");
	phone.covered = true;
	help.rerender(route());
	later();
	expect(heard()).toEqual(["Couldn't save that."]);
	phone.covered = false;
	help.rerender(route());
	toast("Couldn't send that.");
	later();
	expect(heard()).toEqual(["Couldn't save that."]);
});

it("reads out at once that a line of help itself can't open", async () => {
	phone.openURL.mockRejectedValue(new Error("no mail"));
	help = renderTree(route());
	await act(async () => reportError());
	expect(heard()).toEqual([COPY.toast.noMail]);
});

it("waits for help over the app lock too, which has no route", () => {
	phone.covered = "no route";
	help = renderTree(lockHelp(vi.fn()));
	toast("Couldn't save that.");
	later();
	expect(heard()).toEqual([]);
	help.unmount();
	later();
	expect(heard()).toEqual(["Couldn't save that."]);
});
