/** The glass field, on a native text that tells its listener of a change as it is set, as Expo's does. */
import { createElement, createRef, type ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import type { TimelineItem } from "../../item-text";
import type { FieldHandle } from "./composer-row-props";

const native = vi.hoisted(() => {
	let held = "";
	let telling = false;
	const text = {
		get: () => held,
		onChange: null as ((next: string) => void) | null,
		set: (next: string) => {
			held = next;
			// What the listener sets itself isn't told again.
			if (!telling) {
				telling = true;
				text.onChange?.(next);
				telling = false;
			}
		},
	};
	return text;
});
/**
 * Where the field says its cursor is. It says nothing when code sets its text, and a listener
 * can't be taken off from inside a worklet: Expo doesn't hear it.
 */
const selection = vi.hoisted(() => {
	let held = { end: 0, start: 0 };
	let listener: ((next: typeof held) => void) | null = null;
	let telling = false;
	return {
		get: () => held,
		set onChange(next: typeof listener) {
			if (!telling) {
				listener = next;
			}
		},
		/** They move the cursor, or the field first says where it is. */
		report: (at: number) => {
			held = { end: at, start: at };
			telling = true;
			listener?.(held);
			telling = false;
		},
		set: (next: typeof held) => {
			held = next;
		},
	};
});

/** The row's width beside its full one, and the keyboard coming to rest. */
const row = vi.hoisted(() => ({
	narrower: (): number => 0,
	rest: (_height: number) => undefined as unknown,
}));

vi.mock("@expo/ui/swift-ui", () => ({
	Button: () => null,
	GlassEffectContainer: () => null,
	HStack: () => null,
	Image: () => null,
	TextField: () => null,
	useNativeState: (first: unknown) =>
		typeof first === "string" ? native : selection,
}));
vi.mock("@expo/ui/swift-ui/modifiers", () => {
	const modifier = () => ({});
	return {
		accessibilityIdentifier: modifier,
		accessibilityLabel: modifier,
		buttonStyle: modifier,
		clipShape: modifier,
		contentShape: modifier,
		disabled: modifier,
		fixedSize: modifier,
		font: modifier,
		frame: modifier,
		glassEffect: modifier,
		lineLimit: modifier,
		padding: modifier,
		shapes: { rectangle: modifier },
		tint: modifier,
	};
});
vi.mock("expo-glass-effect", () => ({ isLiquidGlassAvailable: () => true }));
vi.mock("react-native", () => ({ StyleSheet: { hairlineWidth: 1 / 3 } }));
vi.mock("react-native-keyboard-controller", () => ({
	useKeyboardHandler: (on: { onEnd: (at: { height: number }) => void }) => {
		row.rest = (height) => on.onEnd({ height });
	},
}));
vi.mock("react-native-reanimated", async () => {
	const { useState } = await import("react");
	return {
		default: {
			View: (view: {
				children: ReactNode;
				style: () => { paddingRight: number };
			}) => {
				row.narrower = () => view.style().paddingRight;
				return view.children;
			},
		},
		useAnimatedStyle: <T>(style: () => T) => style,
		useSharedValue: <T>(first: T) =>
			useState(() => {
				let now = first;
				return {
					get: () => now,
					set: (next: T) => {
						now = next;
					},
				};
			})[0],
	};
});
vi.mock("react-native-worklets", () => ({
	runOnUIAsync: <A extends unknown[], R>(run: (...args: A) => R, ...args: A) =>
		Promise.resolve(run(...args)),
	scheduleOnRN: <A extends unknown[]>(run: (...args: A) => void, ...args: A) =>
		run(...args),
	scheduleOnUI: (run: () => void) => run(),
}));
vi.mock("@/components/shared/themed-host", () => ({ ThemedHost: () => null }));
vi.mock("@/design/fonts", () => ({ useThemeFaces: () => ({ normal: "" }) }));
vi.mock("@/lib/use-token-color", () => ({ useTokenColor: () => "" }));
vi.mock("./solid-row", () => ({ SolidRow: () => null }));

const A = "a" as TimelineItem["itemId"];

describe("the glass field", () => {
	const glassField = async (text: string) => {
		vi.resetModules();
		const { ComposerRow } = await import("./composer-row.ios");
		const field = createRef<FieldHandle>();
		const onChange = vi.fn();
		native.set(text);
		const tree = renderTree(
			createElement(ComposerRow, {
				canSend: true,
				field,
				onChange,
				onEmoji: () => undefined,
				onSend: () => undefined,
				starts: { key: A, text },
			})
		);
		onTestFinished(tree.unmount);
		return { field, onChange };
	};

	it("gives their own words back whole after an edit, though they start with what was sent", async () => {
		const { field, onChange } = await glassField("Call me");
		const sent = field.current?.takeOut();
		field.current?.show("Call me later", "own", true);
		expect(await sent).toBe("Call me");
		expect(native.get()).toBe("Call me later");
		expect(onChange).toHaveBeenLastCalledWith("Call me later", "own");
	});

	it("puts an emoji at the end of a text it was given, wherever the cursor was before", async () => {
		const { field } = await glassField("Hello");
		selection.report(1);
		selection.report(2);
		field.current?.show("Call me 👍🏽", A, false);
		field.current?.insert("🙏");
		expect(native.get()).toBe("Call me 👍🏽🙏");
		field.current?.show("Hello", "own", false);
		selection.report(5);
		selection.report(3);
		field.current?.insert("🙏");
		expect(native.get()).toBe("Hel🙏lo");
	});

	it("puts an emoji where the cursor is in a draft it opened with", async () => {
		const { field } = await glassField("Hello");
		// The first is the field's own, before anyone has touched it, and isn't where they are.
		selection.report(1);
		field.current?.insert("🙏");
		expect(native.get()).toBe("Hello🙏");
		selection.report(2);
		field.current?.insert("🤩");
		expect(native.get()).toBe("He🤩llo🙏");
	});

	it("doesn't take the draft's end for the cursor in a text it was given before it said", async () => {
		const { field } = await glassField("Hello");
		field.current?.show("Call me 👍🏽", A, false);
		selection.report(9);
		field.current?.insert("🙏");
		expect(native.get()).toBe("Call me 👍🏽🙏");
	});

	it("lays its buttons out again wherever the keyboard comes to rest, so VoiceOver finds them there", async () => {
		await glassField("");
		const widths = [336, 336, 291, 0].map((height) => {
			row.rest(height);
			return row.narrower();
		});
		const [opened, again, shorter, closed] = widths;
		expect(opened).not.toBe(0);
		// The keyboard can say twice that it rests in one place.
		expect(again).toBe(opened);
		expect(shorter).not.toBe(again);
		expect(closed).not.toBe(shorter);
	});

	it("lays them out again as the keyboard closes under a chat opened with it up", async () => {
		await glassField("");
		const before = row.narrower();
		row.rest(0);
		expect(row.narrower()).not.toBe(before);
	});
});
