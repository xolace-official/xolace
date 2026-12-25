import { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { SolidPill } from "../solid-pill";
import type { ComposerRowProps } from "./composer-row-props";
import { type Change, lastSend, leftInField, NOTHING_SENT } from "./draft";

/** About six lines. */
const TALLEST = 150;
const SEND = { android: "send", ios: "paperplane.fill" } as const;

export function SolidRow({
	canSend,
	field,
	onChange,
	onSend,
}: ComposerRowProps) {
	const muted = useTokenColor("muted");
	const onAccent = useTokenColor("accent-foreground");
	const faces = useThemeFaces();
	// React Native drops a value that a key press overtook, then tries it again on that key's
	// change. So this can lag fast typing, but what gets sent never comes from here.
	const [value, setValue] = useState("");
	// React Native measures the field before it takes in text set from here, and only a second
	// layout corrects its height. The changed limit asks for one; typed text doesn't need it.
	const [measured, setMeasured] = useState("");
	const maxHeight = measured === value ? TALLEST : TALLEST + 1;
	// biome-ignore lint/plugin/no-unreasoned-effect: the second layout can only follow the first commit.
	useLayoutEffect(() => setMeasured(value), [value]);
	const draft = useRef("");
	const last = useRef(NOTHING_SENT);
	const hold = (text: string) => {
		draft.current = text;
		setValue(text);
		onChange(text);
	};
	const change = (made: Change) => {
		const left = leftInField(last.current, made);
		// A trimmed field is cleared again; an untrimmed one shows that the clear has taken.
		last.current =
			left === made.text
				? NOTHING_SENT
				: { clearedAt: performance.now(), sent: last.current.sent };
		hold(left);
		setMeasured(made.text);
	};
	useImperativeHandle(field, () => ({
		setText: (text) => {
			// What goes back is the sent text, so the next key press must not trim it.
			last.current = NOTHING_SENT;
			hold(text);
		},
		takeOut: () => {
			const sent = draft.current;
			last.current = lastSend(last.current, {
				clearedAt: performance.now(),
				sent,
			});
			hold("");
			return Promise.resolve(sent);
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
					placeholder={COPY.composer.field}
					placeholderTextColor={muted}
					style={{ fontFamily: faces.normal, maxHeight }}
					testID="chat-composer"
					value={value}
				/>
			</SolidPill>
			{/* One button that only changes colour: swapped, its icon draws a beat late on Android. */}
			<GlassButton
				accessibilityLabel={COPY.composer.send}
				accessibilityState={{ disabled: !canSend }}
				className="size-11 items-center justify-center"
				disabled={!canSend}
				fill={canSend ? "accent" : "secondary"}
				hitSlop={6}
				onPress={onSend}
				testID="chat-send"
			>
				<Icon color={canSend ? onAccent : muted} name={SEND} size={18} />
			</GlassButton>
		</View>
	);
}
