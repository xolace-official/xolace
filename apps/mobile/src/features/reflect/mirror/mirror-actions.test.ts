import { act, createElement, type ReactNode } from "react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { MirrorActions } from "./mirror-actions";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

interface ViewProps {
	children?: ReactNode;
	entering?: number;
	pointerEvents?: string;
}

const screen = vi.hoisted(() => ({
	/** When "That's it" starts to fade in, and whether Android would give it a tap. */
	button: { fadesInAt: -1, tappable: false },
	state: { canSayMore: true, landN: 1, nq: false, sayMore: false },
}));

vi.mock("react-native-pulsar", () => ({
	Presets: { System: { selection: vi.fn() } },
}));
vi.mock("react-native-reanimated", async () => {
	const { createContext, createElement: h, useContext } = await import("react");
	const Around = createContext({ fadesInAt: 0, tappable: true });
	// Android's hit test skips a view for its pointerEvents, never for its opacity.
	const View = ({ children, entering, pointerEvents }: ViewProps) => {
		const around = useContext(Around);
		const value = {
			fadesInAt: entering ?? around.fadesInAt,
			tappable: around.tappable && pointerEvents !== "none",
		};
		return h(Around.Provider, { value }, children);
	};
	const Button = () => {
		screen.button = useContext(Around);
		return null;
	};
	return {
		Button,
		default: { View },
		useAnimatedStyle: () => ({}),
		useSharedValue: () => ({ get: () => 0, set: vi.fn() }),
		withTiming: vi.fn(),
	};
});
vi.mock("@/components/shared/app-text", () => ({ AppText: () => null }));
vi.mock("@/components/shared/glass-button", async () => {
	const mocked = await import("react-native-reanimated");
	return { GlassButton: (mocked as unknown as { Button: unknown }).Button };
});
vi.mock("@/components/shared/press-scale", () => ({ PressScale: () => null }));
vi.mock("@/design/entering", () => ({ fadeUp: (delay: number) => delay }));
vi.mock("@/design/springs", () => ({ PLAY_AS_CHOSEN: {} }));
vi.mock("@/lib/haptics", () => ({
	playAffirmativePress: vi.fn(),
	playCompassionateHold: vi.fn(),
	playSoftPress: vi.fn(),
}));
vi.mock("../copy", () => ({ COPY: { mirror: {} } }));
vi.mock("../motion", () => ({ ACTIONS: { ms: 400, stepMs: 200 } }));
vi.mock("../reflect-data", () => ({
	useReflect: () => ({ actions: {}, state: { ...screen.state } }),
}));
vi.mock("../reflect-draw", () => ({
	useReflectDraw: () => ({ reduced: false }),
}));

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

it("takes no tap on That's it before it starts to show, on every landing", () => {
	const actions = () => createElement(MirrorActions, { startMs: 5000 });
	const tree = renderTree(actions());
	for (const landN of [1, 2]) {
		screen.state.landN = landN;
		tree.rerender(actions());
		const { fadesInAt } = screen.button;
		expect(fadesInAt).toBeGreaterThan(5000);
		expect(screen.button.tappable).toBe(false);
		wait(fadesInAt - 1);
		expect(screen.button.tappable).toBe(false);
		wait(1);
		expect(screen.button.tappable).toBe(true);
	}
	tree.unmount();
});
