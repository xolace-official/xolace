/** The finger that holds a message: what it picks as it lets go. */
import { act, createElement } from "react";
import { expect, it, onTestFinished, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { HoldTarget } from "./hold-target";
import {
	aroundBubble,
	type MenuLayout,
	menuLayout,
	type Spot,
} from "./menu-layout";

interface Finger {
	absoluteX: number;
	absoluteY: number;
	canceled?: boolean;
	translationX: number;
	translationY: number;
}
const gesture = vi.hoisted(() => ({
	now: {} as Record<
		"onActivate" | "onDeactivate" | "onUpdate",
		(finger: unknown) => void
	>,
}));
vi.mock("react-native-gesture-handler", () => ({
	GestureDetector: () => null,
	usePanGesture: (made: typeof gesture.now) => {
		gesture.now = made;
	},
}));
vi.mock("react-native-worklets", () => ({
	scheduleOnRN: (run: () => void) => run(),
}));
vi.mock("@/lib/haptics", () => ({ playTextureSelect: vi.fn() }));

const shared = <T>(first: T) => {
	let now = first;
	return {
		get: () => now,
		set: (next: T) => {
			now = next;
		},
	};
};

const LAYOUT = menuLayout({
	actions: 4,
	apart: 3,
	bottom: 34,
	frame: { height: 40, width: 200, x: 180, y: 700 },
	mine: true,
	note: false,
	panelTakes: 240,
	picking: false,
	reacts: true,
	rowHeight: 44,
	screen: { height: 844, width: 390 },
	top: 47,
});
/** How far the menu still has to go up as the finger lets go. */
const TO_GO = 44;

/** A message held until its menu is up, with the finger on a row of the panel. */
function holding() {
	const hover = shared<Spot | null>(null);
	const picked = shared<Spot | null>(null);
	const top = shared(LAYOUT.bubble.y + TO_GO);
	const layout = shared<MenuLayout | null>(null);
	const pointer = { hover, layout, picked, top } as unknown as Parameters<
		typeof HoldTarget
	>[0]["pointer"];
	const props = {
		children: null,
		enabled: true,
		onHold: () => layout.set(aroundBubble(LAYOUT)),
		pointer,
	};
	const tree = renderTree(createElement(HoldTarget, props));
	onTestFinished(tree.unmount);
	/** In the middle of this row, as the panel is once it stands still. */
	const on = (row: number, more: Partial<Finger> = {}): Finger => ({
		absoluteX: LAYOUT.panel.x + 60,
		absoluteY: LAYOUT.panel.y + 6 + (row + 0.5) * LAYOUT.rowHeight,
		translationX: 0,
		translationY: 60,
		...more,
	});
	const does = (what: keyof typeof gesture.now, finger: Finger) =>
		act(() => gesture.now[what](finger));
	does("onActivate", on(1));
	return { does, hover, on, picked, top };
}

it("picks the row that is under the finger as it lets go, though the menu moved on beneath it", () => {
	const { does, hover, on, picked, top } = holding();
	does("onUpdate", on(2));
	expect(hover.get()).toEqual({ index: 1, zone: "panel" });
	// The finger stopped, so nothing was heard of it as the menu went the rest of its way.
	top.set(LAYOUT.bubble.y);
	does("onDeactivate", on(2));
	expect(picked.get()).toEqual({ index: 2, zone: "panel" });
	expect(hover.get()).toBeNull();
});

it("picks what it shows on while the menu is still moving", () => {
	const { does, on, picked, top } = holding();
	does("onUpdate", on(2));
	top.set(LAYOUT.bubble.y + TO_GO - 10);
	does("onDeactivate", on(2));
	expect(picked.get()).toEqual({ index: 1, zone: "panel" });
});

it("picks nothing for a finger that only held, or that the phone took away", () => {
	const { does, on, picked, top } = holding();
	top.set(LAYOUT.bubble.y);
	does("onUpdate", on(2, { translationY: 4 }));
	does("onDeactivate", on(2, { translationY: 4 }));
	expect(picked.get()).toBeNull();
	does("onUpdate", on(2));
	does("onDeactivate", on(2, { canceled: true }));
	expect(picked.get()).toBeNull();
});
