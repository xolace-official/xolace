import { createElement } from "react";
import { afterAll, expect, it, vi } from "vitest";
import { isHelpOpen } from "@/lib/open-help";
import { renderTree } from "@/lib/test/mount-hook";
import { CareCard } from "./care-card";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const nothing = vi.hoisted(() => () => null);

vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("react-native-pulsar", () => ({ Presets: { peal: vi.fn() } }));
vi.mock("react-native-reanimated", () => {
	const spring = {
		damping: () => spring,
		mass: () => spring,
		stiffness: () => spring,
	};
	return {
		default: { View: nothing },
		Easing: { bezier: vi.fn() },
		LinearTransition: { springify: () => spring },
		useAnimatedStyle: () => ({}),
		useSharedValue: () => ({ get: () => 0, set: vi.fn() }),
		withDelay: vi.fn(),
		withTiming: vi.fn(),
	};
});
vi.mock("@/components/shared/app-text", () => ({ AppText: nothing }));
vi.mock("@/components/shared/glass-button", () => ({ GlassButton: nothing }));
vi.mock("@/components/shared/press-scale", () => ({ PressScale: nothing }));
vi.mock("@/design/springs", () => ({ PLAY_AS_CHOSEN: {}, REDUCED_FADE_MS: 0 }));
vi.mock("@/design/type", () => ({ FONTS: {} }));
vi.mock("@/lib/haptics", () => ({
	playAffirmativePress: vi.fn(),
	playSoftPress: vi.fn(),
}));
vi.mock("@/lib/use-token-color", () => ({ useTokenColor: () => "" }));
vi.mock("../copy", () => ({ COPY: { care: {} } }));
vi.mock("../layout", () => ({ LAYOUT: { care: {} } }));
vi.mock("../motion", () => ({
	CARE_IN: {},
	MORPH: { spring: {} },
	TIDE: {},
}));
vi.mock("../reflect-data", () => ({
	useReflect: () => ({ actions: {}, state: { care: "main", mirror: {} } }),
}));
vi.mock("../reflect-draw", () => ({
	useReflectDraw: () => ({ light: { tide: { set: vi.fn() } }, reduced: true }),
}));
vi.mock("../reflect-model", () => ({ timeline: () => ({ writeEnd: 0 }) }));
vi.mock("./breathe", () => ({ Breathe: nothing }));
vi.mock("./resources", () => ({ Resources: nothing }));

it("holds Reflect while it shows", () => {
	const tree = renderTree(createElement(CareCard));
	expect(isHelpOpen()).toBe(true);
	tree.unmount();
	expect(isHelpOpen()).toBe(false);
});
