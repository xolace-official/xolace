import { useImperativeHandle, useState } from "react";
import { TextInput, View } from "react-native";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { SolidPill } from "../solid-pill";
import type { ComposerRowProps } from "./composer-row-props";

const PLUS = { android: "add", ios: "plus" } as const;
const MOOD = { android: "mood", ios: "face.smiling" } as const;
const SEND = { android: "send", ios: "paperplane.fill" } as const;

export function SolidRow({
	canSend,
	field,
	onChange,
	onSend,
}: ComposerRowProps) {
	const foreground = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const onAccent = useTokenColor("accent-foreground");
	const faces = useThemeFaces();
	// React Native drops a value that a key press overtook, then tries it again on that key's
	// change. So this can lag fast typing, but what gets sent never comes from here.
	const [value, setValue] = useState("");
	useImperativeHandle(field, () => ({
		setText: setValue,
		takeOut: () => setValue(""),
	}));
	return (
		<View className="flex-row items-end gap-2">
			<SolidPill className="size-11 items-center justify-center">
				<Icon color={foreground} name={PLUS} size={20} />
			</SolidPill>
			<SolidPill className="min-h-11 flex-1 flex-row items-end pr-3 pl-4">
				<TextInput
					accessibilityLabel={COPY.composer.field}
					className="max-h-[150px] flex-1 py-[9px] text-[17px] text-foreground leading-[22px]"
					multiline
					onChange={({ nativeEvent, timeStamp }) =>
						setValue(onChange({ madeAt: timeStamp, text: nativeEvent.text }))
					}
					placeholder={COPY.composer.field}
					placeholderTextColor={muted}
					style={{ fontFamily: faces.normal }}
					testID="chat-composer"
					value={value}
				/>
				<View className="mb-[11px] ml-2">
					<Icon color={muted} name={MOOD} size={20} />
				</View>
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
