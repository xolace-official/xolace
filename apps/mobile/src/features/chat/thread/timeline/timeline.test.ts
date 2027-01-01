/** Going down to the newest message, by sending one and by the button over the composer. */
import { act, createElement } from "react";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { NewMessages } from "../new-messages";
import type { TimelineRow } from "./rows";
import { Timeline } from "./timeline";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const SCREEN = 800;
const chat = vi.hoisted(() => ({
	away: 0,
	down: () => {
		// Set by the button as it draws.
	},
	drawn: undefined as { bottom?: number } | undefined,
	reduced: false,
	/** Tells the button that they came to the newest message, or left it. */
	scrolled: () => {
		// Set by the button as it listens.
	},
	scrollToEnd: vi.fn(),
	shown: false,
	unseen: 1,
}));
const nothing = vi.hoisted(() => () => null);

// The test renderer's React is older than useEffectEvent.
vi.mock("react", async (original) => {
	const react = await original<typeof import("react")>();
	return { ...react, useEffectEvent: (does: () => void) => does };
});
vi.mock("react-native", () => ({
	View: ({ children }: { children?: unknown }) => children,
}));
vi.mock("react-native-gesture-handler", () => ({
	GestureDetector: ({ children }: { children?: unknown }) => children,
}));
vi.mock("react-native-reanimated", () => ({
	default: { View: ({ children }: { children?: unknown }) => children },
}));
vi.mock("@/components/shared/app-text", () => ({ AppText: nothing }));
vi.mock("@/components/shared/glass-button", () => ({
	GlassButton: ({ onPress }: { onPress: () => void }) => {
		chat.down = onPress;
		chat.shown = true;
		return null;
	},
}));
vi.mock("@/components/shared/icon", () => ({ Icon: nothing }));
vi.mock("@/design/entering", () => ({ shortFade: () => undefined }));
vi.mock("@/lib/motion/use-effective-reduced-motion", () => ({
	useEffectiveReducedMotion: () => chat.reduced,
}));
vi.mock("@/lib/use-token-color", () => ({ useTokenColor: () => "" }));
vi.mock("../thread-data", () => ({
	useThreadScreen: () => ({
		actions: {},
		state: {
			list: {
				getState: () => ({
					distanceFromEnd: chat.away,
					isWithinMaintainScrollAtEndThreshold: chat.away <= SCREEN / 10,
					listen: (_: string, heard: () => void) => {
						chat.scrolled = heard;
						return () => {
							// Nothing to take off.
						};
					},
					scrollLength: SCREEN,
				}),
				scrollToEnd: chat.scrollToEnd,
			},
			part: { away: false, id: "newest" },
			unseen: chat.unseen,
		},
	}),
}));
vi.mock("./keyboard-list", () => ({
	KeyboardList: ({ alwaysRender }: { alwaysRender?: { bottom?: number } }) => {
		chat.drawn = alwaysRender;
		return null;
	},
}));
vi.mock("./time-reveal", () => ({ useTimeReveal: () => ({}) }));
vi.mock("./timeline-item", () => ({ TimelineItem: nothing }));
vi.mock("./typing-bubble", () => ({ TypingBubble: nothing }));

beforeEach(() => {
	chat.away = 0;
	chat.reduced = false;
	chat.scrollToEnd.mockReset();
	chat.unseen = 1;
});

const row = (place: number) =>
	({ id: `item-${place}`, kind: "message", mine: true, place }) as TimelineRow;
const timeline = (rows: TimelineRow[]) =>
	createElement(Timeline, { rows } as unknown as Parameters<
		typeof Timeline
	>[0]);

/** Sends one from `away` points above the newest: how the list went down, if it did. */
function send(away: number) {
	chat.away = away;
	const tree = renderTree(timeline([row(1)]));
	tree.rerender(timeline([row(1), row(2)]));
	tree.unmount();
	return chat.scrollToEnd.mock.calls;
}

it("slides down to what they sent from within a screen of it", () => {
	expect(send(SCREEN)).toEqual([[{ animated: true }]]);
});

it("jumps down from further up, where sliding would pass rows not drawn yet", () => {
	expect(send(SCREEN + 1)).toEqual([[{ animated: false }]]);
});

it("jumps with reduced motion, however near", () => {
	chat.reduced = true;
	expect(send(10)).toEqual([[{ animated: false }]]);
});

it("keeps a screenful of the newest rows drawn, so a jump never lands on an empty chat", () => {
	send(0);
	expect(chat.drawn?.bottom).toBeGreaterThanOrEqual(15);
});

it("goes down the same way from the new messages button", () => {
	const button = renderTree(createElement(NewMessages));
	chat.away = 10;
	chat.down();
	chat.away = 5 * SCREEN;
	chat.down();
	button.unmount();
	expect(chat.scrollToEnd.mock.calls).toEqual([
		[{ animated: true }],
		[{ animated: false }],
	]);
});

/** Whether the button is there, `away` points above the newest message. */
function shownAt(away: number) {
	chat.away = away;
	chat.shown = false;
	act(() => chat.scrolled());
	return chat.shown;
}

it("shows the button once they scroll up, with nothing new, until they are back down", () => {
	chat.unseen = 0;
	const button = renderTree(createElement(NewMessages));
	expect([shownAt(0), shownAt(SCREEN), shownAt(0)]).toEqual([
		false,
		true,
		false,
	]);
	button.unmount();
});
