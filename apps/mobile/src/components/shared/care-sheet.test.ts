import { createElement } from "react";
import { afterAll, expect, it, vi } from "vitest";
import { isHelpOpen } from "@/lib/open-help";
import { renderTree } from "@/lib/test/mount-hook";
import { type CareCopy, CareSheet } from "./care-sheet";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const nothing = vi.hoisted(() => () => null);

vi.mock("react-native", () => ({
	AccessibilityInfo: {},
	findNodeHandle: vi.fn(),
	Platform: { OS: "ios" },
	Pressable: nothing,
	View: nothing,
}));
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ bottom: 0 }),
}));
vi.mock("@/components/shared/app-text", () => ({ AppText: nothing }));
vi.mock("@/components/shared/glass-button", () => ({ GlassButton: nothing }));
vi.mock("@/components/shared/press-scale", () => ({ PressScale: nothing }));
vi.mock("@/design/fonts", () => ({ useThemeFaces: () => ({}) }));
vi.mock("@/design/springs", () => ({ REDUCED_FADE_MS: 0 }));
vi.mock("./sheet-fade", () => ({ SHEET_MS: 0, SheetFade: nothing }));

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
	tree.rerender(sheet(true));
	expect(isHelpOpen()).toBe(true);
	tree.rerender(sheet(false));
	expect(isHelpOpen()).toBe(false);
	tree.rerender(sheet(true));
	tree.unmount();
	expect(isHelpOpen()).toBe(false);
});
