/**
 * When Today's quiet Xolace+ line counts as seen (#1337). Failure modes: it's
 * recorded, and settled on that kindling, while it was still behind the tab bar,
 * scrolled off, under another screen or only flicked past.
 *
 * Only the libraries are stand-ins: a shared value is a box, and a reaction runs
 * after each render instead of on the UI thread. The test renderer is older than
 * `useEffectEvent`, so that hands back the callback, which never changes here.
 */
import { act, createElement } from "react";
import type { SharedValue } from "react-native-reanimated";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { TodayFrame, type TodayFrameValue } from "../today-frame";
import { useLineSeen } from "./use-line-seen";

vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

vi.mock("react", async (original) => ({
	...(await original<typeof import("react")>()),
	useEffectEvent: (callback: unknown) => callback,
}));
const nav = vi.hoisted(() => ({ focused: true }));
vi.mock("expo-router", () => ({ useIsFocused: () => nav.focused }));
vi.mock("react-native-worklets", () => ({
	scheduleOnRN: (fn: (value: unknown) => void, value: unknown) => fn(value),
}));
vi.mock("react-native-reanimated", async () => {
	const { useEffect, useRef } = await import("react");
	return {
		useAnimatedReaction: (
			prepare: () => unknown,
			react: (now: unknown, before: unknown) => void
		) => {
			const before = useRef<unknown>(null);
			useEffect(() => {
				const now = prepare();
				react(now, before.current);
				before.current = now;
			});
		},
	};
});

const FOLD = 600;
const place = { bottom: 0, scrollY: 0, waiting: false };
const box = (read: () => number) =>
	({ get: read }) as unknown as SharedValue<number>;
const bottom = box(() => place.bottom);
const scrollY = box(() => place.scrollY);
const onSeen = vi.fn();

function Line() {
	useLineSeen(bottom, onSeen);
	return null;
}
const today = () =>
	createElement(
		TodayFrame,
		{
			value: {
				fold: FOLD,
				scrollY,
				viewH: 750,
				waiting: place.waiting,
			} as TodayFrameValue,
		},
		createElement(Line)
	);
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
	vi.useFakeTimers();
	nav.focused = true;
	Object.assign(place, { bottom: 500, scrollY: 0, waiting: false });
	onSeen.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
});

describe("the Xolace+ line is seen", () => {
	it("after half a second in sight, once", () => {
		const t = renderTree(today());
		wait(499);
		expect(onSeen).not.toHaveBeenCalled();
		wait(1);
		expect(onSeen).toHaveBeenCalledTimes(1);

		t.rerender(today());
		wait(5000);
		expect(onSeen).toHaveBeenCalledTimes(1);
		t.unmount();
	});

	it.each<[string, () => void, () => void]>([
		[
			"behind the tab bar",
			() => Object.assign(place, { bottom: 650 }),
			() => Object.assign(place, { scrollY: 100 }),
		],
		[
			"scrolled off the top",
			() => Object.assign(place, { scrollY: 550 }),
			() => Object.assign(place, { scrollY: 0 }),
		],
		[
			"not laid out yet",
			() => Object.assign(place, { bottom: 0 }),
			() => Object.assign(place, { bottom: 500 }),
		],
		[
			"under another screen",
			() => Object.assign(nav, { focused: false }),
			() => Object.assign(nav, { focused: true }),
		],
		[
			"waiting for Today to reveal itself",
			() => Object.assign(place, { waiting: true }),
			() => Object.assign(place, { waiting: false }),
		],
	])("not while %s, only once it's in sight", (_, hide, reveal) => {
		hide();
		const t = renderTree(today());
		wait(5000);
		expect(onSeen).not.toHaveBeenCalled();

		reveal();
		t.rerender(today());
		wait(500);
		expect(onSeen).toHaveBeenCalledTimes(1);
		t.unmount();
	});

	it("not when flicked past", () => {
		const t = renderTree(today());
		wait(400);
		place.scrollY = 550;
		t.rerender(today());
		wait(5000);
		expect(onSeen).not.toHaveBeenCalled();
		t.unmount();
	});
});
