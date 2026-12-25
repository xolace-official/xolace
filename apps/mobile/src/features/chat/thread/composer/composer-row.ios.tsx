import {
	Button,
	GlassEffectContainer,
	HStack,
	Image,
	TextField,
	useNativeState,
} from "@expo/ui/swift-ui";
import {
	accessibilityHidden,
	accessibilityIdentifier,
	accessibilityLabel,
	buttonStyle,
	clipShape,
	disabled,
	fixedSize,
	font,
	frame,
	glassEffect,
	lineLimit,
	padding,
	tint,
} from "@expo/ui/swift-ui/modifiers";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { useImperativeHandle } from "react";
import { scheduleOnUI } from "react-native-worklets";
import { ThemedHost } from "@/components/shared/themed-host";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import type { ComposerRowProps } from "./composer-row-props";
import { SolidRow } from "./solid-row";

const LINES = 6;
const SIZE = 44;
const GLASS = isLiquidGlassAvailable();
const PLUS_GLASS = glassEffect({
	glass: { variant: "regular" },
	shape: "circle",
});
const FIELD_GLASS = glassEffect({
	cornerRadius: SIZE / 2,
	glass: { interactive: true, variant: "regular" },
	shape: "roundedRectangle",
});

/**
 * When the change being handled was made. The SwiftUI field passes on only the text, so this
 * reads the event React is handing out. With none, the change counts as new and stays whole.
 */
const madeAt = () =>
	(globalThis as { event?: { timeStamp?: number } }).event?.timeStamp ??
	performance.now();

export function ComposerRow(props: ComposerRowProps) {
	return GLASS ? <GlassRow {...props} /> : <SolidRow {...props} />;
}

function GlassRow({ canSend, field, onChange, onSend }: ComposerRowProps) {
	const foreground = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const accent = useTokenColor("accent");
	const onAccent = useTokenColor("accent-foreground");
	const faces = useThemeFaces();
	const text = useNativeState("");
	useImperativeHandle(field, () => ({
		setText: (next) => {
			text.value = next;
		},
		// On the main thread nothing can be typed between reading the text and changing it.
		takeOut: (sent) =>
			scheduleOnUI(() => {
				"worklet";
				const held = text.value;
				if (held.startsWith(sent)) {
					text.value = held.slice(sent.length);
				}
			}),
	}));
	return (
		<ThemedHost ignoreSafeArea="keyboard" matchContents={{ vertical: true }}>
			<GlassEffectContainer spacing={8}>
				<HStack alignment="bottom" spacing={8}>
					<Image
						color={foreground}
						modifiers={[
							frame({ height: SIZE, width: SIZE }),
							PLUS_GLASS,
							accessibilityHidden(),
						]}
						size={20}
						systemName="plus"
					/>
					<HStack alignment="bottom" modifiers={[FIELD_GLASS]} spacing={0}>
						<TextField
							axis="vertical"
							modifiers={[
								padding({ horizontal: 14, vertical: 11 }),
								font({ family: faces.normal, size: 17 }),
								lineLimit(LINES),
								fixedSize({ horizontal: false, vertical: true }),
								accessibilityLabel(COPY.composer.field),
								accessibilityIdentifier("chat-composer"),
							]}
							onTextChange={(next) =>
								onChange({ madeAt: madeAt(), text: next })
							}
							placeholder={COPY.composer.field}
							text={text}
						/>
						<Image
							color={muted}
							modifiers={[
								padding({ bottom: 12, trailing: 12 }),
								accessibilityHidden(),
							]}
							size={20}
							systemName="face.smiling"
						/>
					</HStack>
					<Button
						modifiers={[
							buttonStyle("glassProminent"),
							tint(canSend ? accent : muted),
							clipShape("circle"),
							disabled(!canSend),
							accessibilityLabel(COPY.composer.send),
							accessibilityIdentifier("chat-send"),
						]}
						onPress={onSend}
					>
						<Image
							color={canSend ? onAccent : foreground}
							modifiers={[padding({ horizontal: 1, vertical: 6 })]}
							size={16}
							systemName="paperplane.fill"
						/>
					</Button>
				</HStack>
			</GlassEffectContainer>
		</ThemedHost>
	);
}
