import { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import {
	Platform,
	TextInput,
	type TextInputInstance,
	View,
} from "react-native";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { SolidPill } from "../solid-pill";
import { type Change, CLEAR_TAKES_MS } from "./change";
import { type ComposerRowProps, EMOJI_ICON } from "./composer-row-props";
import { plainDraft } from "./draft";
import { insertAt } from "./insert";
import type { Heard } from "./swap";

/** About six lines. */
const TALLEST = 150;
const SEND = { android: "send", ios: "paperplane.fill" } as const;

export function SolidRow({
	canSend,
	field,
	onChange,
	onEmoji,
	onSend,
	starts,
}: ComposerRowProps) {
	const muted = useTokenColor("muted");
	const onAccent = useTokenColor("accent-foreground");
	const faces = useThemeFaces();
	// React Native drops a value that a key press overtook, then tries it again on that key's
	// change. So this can lag fast typing, but what gets sent never comes from here.
	const [value, setValue] = useState(starts.text);
	// React Native measures the field before it takes in text set from here, and only a second
	// layout corrects its height. The changed limit asks for one; typed text doesn't need it.
	const [measured, setMeasured] = useState(starts.text);
	const maxHeight = measured === value ? TALLEST : TALLEST + 1;
	const cursor = useRef({ end: starts.text.length, start: starts.text.length });
	/** Until then, what the native field says of its cursor is about a text that has made way. */
	const cursorHeld = useRef(0);
	/** Where it goes once the text it is in shows. */
	const cursorTo = useRef<number | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: the second layout, and the native cursor, can only follow the first commit.
	useLayoutEffect(() => {
		setMeasured(value);
		if (cursorTo.current !== null) {
			input.current?.setSelection(cursorTo.current, cursorTo.current);
			cursorTo.current = null;
		}
	}, [value]);
	const [draft] = useState(() => plainDraft(Platform.OS === "ios", starts));
	const liftedAt = useRef(0);
	const input = useRef<TextInputInstance | null>(null);
	const show = ({ key, late, text }: Heard) => {
		setValue(text);
		onChange(text, key);
		if (late) {
			onChange(late.text, late.key);
		}
	};
	/** iOS doesn't say where its cursor is after a text set from here, so it is put somewhere. */
	const moveTo = (at: number, shown: string) => {
		cursor.current = { end: at, start: at };
		if (shown === value) {
			input.current?.setSelection(at, at);
		} else {
			cursorTo.current = at;
		}
	};
	const change = (made: Change) => {
		const heard = draft.changed(made);
		cursorHeld.current = 0;
		if (heard.text !== made.text) {
			// iOS says next where the cursor is in the text it changed, which isn't what shows.
			moveTo(heard.text.length, heard.text);
			cursorHeld.current = made.madeAt + CLEAR_TAKES_MS;
		}
		show(heard);
		setMeasured(made.text);
	};
	useImperativeHandle(field, () => ({
		focus: () => input.current?.focus(),
		insert: (what) => {
			const { key, text } = draft.holds();
			const { at, text: next } = insertAt(text, cursor.current, what);
			moveTo(at, next);
			show(draft.show(next, key, false));
		},
		show: (text, whose, keep) => {
			const shown = draft.show(text, whose, keep);
			moveTo(shown.text.length, shown.text);
			show(shown);
		},
		takeOut: () => {
			const message = draft.takeOut(liftedAt.current);
			show(draft.holds());
			return message;
		},
	}));
	return (
		<View className="flex-row items-end gap-2">
			<SolidPill className="min-h-11 flex-1 flex-row items-end px-4">
				<TextInput
					accessibilityLabel={COPY.composer.field}
					className="flex-1 py-[9px] text-[17px] text-foreground leading-[22px]"
					multiline
					onChange={({ nativeEvent, timeStamp }) =>
						change({ madeAt: timeStamp, text: nativeEvent.text })
					}
					onSelectionChange={({ nativeEvent, timeStamp }) => {
						if (timeStamp >= cursorHeld.current) {
							cursor.current = nativeEvent.selection;
						}
					}}
					placeholder={COPY.composer.field}
					placeholderTextColor={muted}
					ref={input}
					style={{ fontFamily: faces.normal, maxHeight }}
					testID="chat-composer"
					value={value}
				/>
				<PressScale
					accessibilityLabel={COPY.composer.emoji}
					className="-mr-2 size-11 items-center justify-center"
					hitSlop={4}
					onPress={onEmoji}
					testID="chat-emoji"
				>
					<Icon color={muted} name={EMOJI_ICON} size={22} />
				</PressScale>
			</SolidPill>
			{/* One button that only changes colour: swapped, its icon draws a beat late on Android. */}
			<GlassButton
				accessibilityLabel={COPY.composer.send}
				accessibilityState={{ disabled: !canSend }}
				className="size-11 items-center justify-center"
				disabled={!canSend}
				fill={canSend ? "accent" : "secondary"}
				hitSlop={6}
				onPress={({ nativeEvent }) => {
					// A screen reader's press carries no time.
					liftedAt.current = nativeEvent.timestamp || performance.now();
					onSend();
				}}
				testID="chat-send"
			>
				<Icon color={canSend ? onAccent : muted} name={SEND} size={18} />
			</GlassButton>
		</View>
	);
}
