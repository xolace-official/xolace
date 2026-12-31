import { createElement, type ReactNode } from "react";
import { afterAll, expect, it, vi } from "vitest";
import { announceAfterHelp } from "@/lib/announce";
import { isHelpOpen } from "@/lib/open-help";
import { renderTree } from "@/lib/test/mount-hook";
import { type CareCopy, CareSheet } from "./care-sheet";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const nothing = vi.hoisted(() => () => null);
const inside = vi.hoisted(
	() =>
		({ children }: { children?: ReactNode }) =>
			children
);
const button = vi.hoisted(() => vi.fn((_: Button) => null));
const said = vi.hoisted(() => vi.fn());
interface Button {
	onPress: () => void;
	testID: string;
}

vi.mock("react-native", () => ({
	AccessibilityInfo: {
		announceForAccessibility: said,
		announceForAccessibilityWithOptions: said,
	},
	findNodeHandle: vi.fn(),
	Platform: { OS: "ios" },
	Pressable: nothing,
	View: inside,
}));
vi.mock("expo-router", () => ({
	router: { dismissTo: vi.fn(), push: vi.fn() },
}));
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ bottom: 0 }),
}));
vi.mock("@/components/shared/app-text", () => ({ AppText: nothing }));
vi.mock("@/components/shared/glass-button", () => ({ GlassButton: button }));
vi.mock("@/components/shared/press-scale", () => ({ PressScale: button }));
vi.mock("@/design/fonts", () => ({ useThemeFaces: () => ({}) }));
vi.mock("@/design/springs", () => ({ REDUCED_FADE_MS: 0 }));
vi.mock("./sheet-fade", () => ({ SHEET_MS: 0, SheetFade: inside }));

it("holds its page for as long as it is open", () => {
	const sheet = (open: boolean) =>
		createElement(CareSheet, {
			copy: {} as CareCopy,
			from: "piece",
			onClose: nothing,
			open,
			reduced: true,
		});
	const tree = renderTree(sheet(false));
	expect(isHelpOpen()).toBe(false);
	announceAfterHelp("Read at once.");
	tree.rerender(sheet(true));
	expect(isHelpOpen()).toBe(true);
	announceAfterHelp("Waits for it to close.");
	expect(said.mock.calls).toEqual([["Read at once."]]);
	tree.rerender(sheet(false));
	expect(isHelpOpen()).toBe(false);
	tree.rerender(sheet(true));
	tree.unmount();
	expect(isHelpOpen()).toBe(false);
});

it.each(["care-show", "care-breathe", "care-talk"])(
	"closes as they leave by %s, so it holds nothing behind them",
	(testID) => {
		const onClose = vi.fn();
		const tree = renderTree(
			createElement(CareSheet, {
				copy: {} as CareCopy,
				from: "letter",
				onClose,
				open: true,
				reduced: true,
			})
		);
		const pressed = button.mock.calls.findLast(
			([props]) => props.testID === testID
		);
		pressed?.[0].onPress();
		tree.unmount();
		expect(onClose).toHaveBeenCalledOnce();
	}
);
