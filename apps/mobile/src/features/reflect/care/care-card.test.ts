import { act, createElement } from "react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { isHelpOpen } from "@/lib/open-help";
import { renderTree } from "@/lib/test/mount-hook";
import { CareCard } from "./care-card";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const nothing = vi.hoisted(() => () => null);
const screen = vi.hoisted(() => ({
	landN: 1,
	reduced: false,
	/** What the card lets through: Android gives it taps even at opacity 0. */
	touches: undefined as string | undefined,
}));

vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("react-native-pulsar", () => ({ Presets: { peal: vi.fn() } }));
// One object across renders, as the real one is: the card's effect depends on it.
const RISE = vi.hoisted(() => ({ get: () => 0, set: () => undefined }));
vi.mock("react-native-reanimated", () => {
	const spring = {
		damping: () => spring,
		mass: () => spring,
		stiffness: () => spring,
	};
	return {
		default: {
			View: ({ pointerEvents }: { pointerEvents?: string }) => {
				screen.touches = pointerEvents;
				return null;
			},
		},
		Easing: { bezier: vi.fn() },
		LinearTransition: { springify: () => spring },
		useAnimatedStyle: () => ({}),
		useSharedValue: () => RISE,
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
	CARE_IN: { after: 0.5 },
	MORPH: { spring: {} },
	TIDE: {},
}));
vi.mock("../reflect-data", () => ({
	useReflect: () => ({
		actions: {},
		state: { care: "main", landN: screen.landN, mirror: {} },
	}),
}));
const LIGHT = vi.hoisted(() => ({ tide: { set: () => undefined } }));
vi.mock("../reflect-draw", () => ({
	useReflectDraw: () => ({ light: LIGHT, reduced: screen.reduced }),
}));
vi.mock("../reflect-model", () => ({ timeline: () => ({ writeEnd: 4 }) }));
vi.mock("./breathe", () => ({ Breathe: nothing }));
vi.mock("./resources", () => ({ Resources: nothing }));

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

const wait = (ms: number) =>
	act(() => {
		vi.advanceTimersByTime(ms);
	});

it("holds Reflect while it shows", () => {
	const tree = renderTree(createElement(CareCard));
	expect(isHelpOpen()).toBe(true);
	tree.unmount();
	expect(isHelpOpen()).toBe(false);
});

it("takes taps once it rises, on every landing", () => {
	screen.reduced = false;
	const tree = renderTree(createElement(CareCard));
	for (const landN of [1, 2]) {
		screen.landN = landN;
		tree.rerender(createElement(CareCard));
		expect(screen.touches).toBe("none");
		wait(4499);
		expect(screen.touches).toBe("none");
		wait(1);
		expect(screen.touches).toBe("auto");
	}
	tree.unmount();
});

it("takes taps right away with reduced motion", () => {
	screen.reduced = true;
	const tree = renderTree(createElement(CareCard));
	wait(0);
	expect(screen.touches).toBe("auto");
	tree.unmount();
});
