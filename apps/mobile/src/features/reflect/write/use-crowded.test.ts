/**
 * Failure modes: over a restored draft the swap button shows, then vanishes under
 * their eyes; with a hardware keyboard it never shows; it takes the feeling words' room.
 */
import { act } from "react";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { type RenderedHook, renderHook } from "@/lib/test/mount-hook";
import { useCrowded } from "./use-crowded";

vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

type React = (now: boolean, was: boolean | null) => void;
const ui = vi.hoisted(() => ({
	at: 0,
	react: undefined as undefined | React,
	was: null as boolean | null,
}));
vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("react-native-reanimated", () => ({
	useAnimatedReaction: (_: () => boolean, react: React) => {
		ui.react = react;
	},
}));
vi.mock("react-native-worklets", () => ({
	scheduleOnRN: (fn: (up: boolean) => void, up: boolean) => fn(up),
}));

const keyboard = { get: () => ui.at } as Parameters<typeof useCrowded>[0];
/** The keyboard moves; Reanimated also reports once, with no `was`, as the screen opens. */
const move = (to: number) =>
	act(() => {
		ui.at = to;
		const now = to > 0.01;
		ui.react?.(now, ui.was);
		ui.was = now;
	});
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

let hook: RenderedHook<boolean, boolean>;
const open = (picked: boolean) => {
	hook = renderHook((p: boolean) => useCrowded(keyboard, p), picked);
	move(0);
};

beforeEach(() => {
	vi.useFakeTimers();
	Object.assign(ui, { at: 0, was: null });
});
afterEach(() => {
	hook.unmount();
	vi.useRealTimers();
});

describe("the swap button steps aside", () => {
	it("from the start over a draft with picks, and until the keyboard goes down", () => {
		open(true);
		expect(hook.result()).toBe(true);
		wait(500);
		move(1);
		wait(5000);
		expect(hook.result()).toBe(true);
		move(0);
		expect(hook.result()).toBe(false);
	});

	it("but comes back when no keyboard opens", () => {
		open(true);
		// Reflect focuses the field a moment after it opens: a keyboard may still come.
		wait(500);
		expect(hook.result()).toBe(true);
		wait(5000);
		expect(hook.result()).toBe(false);
	});

	it("only once the keyboard moves after a first pick", () => {
		open(false);
		move(1);
		wait(5000);
		hook.rerender(true);
		expect(hook.result()).toBe(false);
		move(0);
		expect(hook.result()).toBe(false);
		move(1);
		expect(hook.result()).toBe(true);
	});
});
