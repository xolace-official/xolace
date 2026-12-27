/** The plain field, on a native one that says nothing of a text set from code, as iOS's does. */
import { act, createElement, createRef } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import type { TimelineItem } from "../../item-text";
import type { FieldHandle } from "./composer-row-props";
import type { Heard } from "./swap";

interface Selection {
	end: number;
	start: number;
}

const native = vi.hoisted(() => ({
	cursor: 0,
	/** The finger lifts from Send. */
	send: (): void => undefined,
	/** Someone taps in the text. */
	tap: (_at: number): void => undefined,
	text: "",
	/** The keyboard makes the text this, with the cursor at its end, as an autocorrection does. */
	types: (_text: string): void => undefined,
}));

vi.mock("react-native", async () => {
	const { useImperativeHandle, useLayoutEffect } = await import("react");
	return {
		Platform: { OS: "ios" },
		TextInput: ({
			onChange,
			onSelectionChange,
			ref,
			value,
		}: {
			onChange: (event: {
				nativeEvent: { text: string };
				timeStamp: number;
			}) => void;
			onSelectionChange: (event: {
				nativeEvent: { selection: Selection };
				timeStamp: number;
			}) => void;
			ref: React.Ref<unknown>;
			value: string;
		}) => {
			native.tap = (at) => {
				native.cursor = at;
				onSelectionChange({
					nativeEvent: { selection: { end: at, start: at } },
					timeStamp: performance.now(),
				});
			};
			// iOS tells of the text first, then of where that left the cursor.
			native.types = (text) => {
				native.text = text;
				onChange({ nativeEvent: { text }, timeStamp: performance.now() });
				native.tap(text.length);
			};
			useImperativeHandle(ref, () => ({
				focus: () => undefined,
				setSelection: (at: number) => {
					native.cursor = at;
				},
			}));
			// iOS takes in the text as React commits it. React Native gives it again after a change
			// that left the field with another one, though the value stayed the same.
			useLayoutEffect(() => {
				if (value !== native.text) {
					// It keeps its distance to the end.
					native.cursor += value.length - native.text.length;
					native.text = value;
				}
			});
			return null;
		},
		View: ({ children }: { children?: React.ReactNode }) => children,
	};
});
vi.mock("@/components/shared/glass-button", () => ({
	GlassButton: ({
		onPress,
	}: {
		onPress: (event: { nativeEvent: { timestamp: number } }) => void;
	}) => {
		native.send = () =>
			onPress({ nativeEvent: { timestamp: performance.now() } });
		return null;
	},
}));
vi.mock("@/components/shared/icon", () => ({ Icon: () => null }));
vi.mock("@/components/shared/press-scale", () => ({ PressScale: () => null }));
vi.mock("@/design/fonts", () => ({ useThemeFaces: () => ({ normal: "" }) }));
vi.mock("@/lib/use-token-color", () => ({ useTokenColor: () => "" }));
vi.mock("../solid-pill", () => ({
	SolidPill: ({ children }: { children?: React.ReactNode }) => children,
}));

const BLOCKED = "a" as TimelineItem["itemId"];

/** A field with their own words in it, and the cursor after `cursor` letters. */
async function writing(text: string, cursor: number) {
	vi.resetModules();
	vi.useFakeTimers({ toFake: ["performance"] });
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const { SolidRow } = await import("./solid-row");
	const field = createRef<FieldHandle>();
	const onChange = vi.fn<(text: string, whose: Heard["key"]) => void>();
	const onSend = vi.fn<() => void>();
	Object.assign(native, { cursor: text.length, text });
	const row = renderTree(
		createElement(SolidRow, {
			canSend: true,
			field,
			onChange,
			onEmoji: () => undefined,
			onSend,
			starts: { key: "own", text },
		})
	);
	onTestFinished(row.unmount);
	act(() => native.tap(cursor));
	return {
		insert: (what: string) => act(() => field.current?.insert(what)),
		/** Send is pressed on an edit, whose place `next` takes. Gives what is sent. */
		sends: (next: string) => {
			let sent: Promise<string> | undefined;
			onSend.mockImplementationOnce(() => {
				sent = field.current?.takeOut();
				field.current?.show(next, "own", true);
			});
			act(() => native.send());
			return sent;
		},
		show: (next: string, whose: Heard["key"]) =>
			act(() => field.current?.show(next, whose, false)),
	};
}

it("puts an emoji at the end of a blocked message, and of their own words once those are back", async () => {
	const field = await writing("Hello there", 2);
	field.show("Call me 👍🏽", BLOCKED);
	field.insert("🙏");
	expect(native).toMatchObject({
		cursor: "Call me 👍🏽🙏".length,
		text: "Call me 👍🏽🙏",
	});
	native.tap(0);
	field.show("Hello there", "own");
	field.insert("🙏");
	expect(native).toMatchObject({ cursor: 13, text: "Hello there🙏" });
});

it("has the cursor at the end of a text that was in it already, until they move it", async () => {
	const field = await writing("Hello", 2);
	field.show("Hello", BLOCKED);
	expect(native.cursor).toBe(5);
	native.tap(1);
	field.insert("🙏");
	expect(native).toMatchObject({ cursor: 3, text: "H🙏ello" });
});

it("puts an emoji at the end of the message being edited, though the keyboard corrected their own words as they tapped Edit", async () => {
	const field = await writing("Helo", 4);
	field.show("Call me later", BLOCKED);
	act(() => native.types("Hello"));
	field.insert("🙏");
	expect(native.text).toBe("Call me later🙏");
});

describe("Send on an edit", () => {
	it("sends the edit, though the keyboard corrected their own words as they tapped Edit", async () => {
		const field = await writing("Helo", 4);
		field.show("Call me later", BLOCKED);
		act(() => native.types("Hello"));
		expect(await field.sends("Hello")).toBe("Call me later");
		expect(native.text).toBe("Hello");
	});

	it("sends the word that the keyboard corrected as Send was let go, and leaves their own alone", async () => {
		const field = await writing("Hello", 5);
		field.show("Call me later", BLOCKED);
		vi.advanceTimersByTime(1000);
		act(() => native.types("Call me latr"));
		vi.advanceTimersByTime(1000);
		const sent = field.sends("Hello");
		vi.advanceTimersByTime(10);
		act(() => native.types("Call me later"));
		expect(await sent).toBe("Call me later");
		expect(native.text).toBe("Hello");
	});
});
