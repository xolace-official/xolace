/** The glass field, on a native text that tells its listener of a change as it is set, as Expo's does. */
import { createElement, createRef } from "react";
import { describe, expect, it, vi } from "vitest";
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

vi.mock("@expo/ui/swift-ui", () => ({
	Button: () => null,
	GlassEffectContainer: () => null,
	HStack: () => null,
	Image: () => null,
	TextField: () => null,
	useNativeState: () => native,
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
vi.mock("react-native-reanimated", async () => {
	const { useState } = await import("react");
	return {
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
	it("gives their own words back whole after an edit, though they start with what was sent", async () => {
		vi.resetModules();
		const { ComposerRow } = await import("./composer-row.ios");
		const field = createRef<FieldHandle>();
		const onChange = vi.fn();
		native.set("Call me");
		const row = renderTree(
			createElement(ComposerRow, {
				canSend: true,
				field,
				onChange,
				onEmoji: () => undefined,
				onSend: () => undefined,
				starts: { key: A, text: "Call me" },
			})
		);
		const sent = field.current?.takeOut();
		field.current?.show("Call me later", "own", true);
		expect(await sent).toBe("Call me");
		expect(native.get()).toBe("Call me later");
		expect(onChange).toHaveBeenLastCalledWith("Call me later", "own");
		row.unmount();
	});
});
