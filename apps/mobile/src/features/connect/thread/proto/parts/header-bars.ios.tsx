// PROTOTYPE (throwaway, #1271). The A and B header bars in SwiftUI Liquid Glass, the same
// way the composer is drawn (composer-row.ios.tsx, after Inkigo's InputControls): system
// `.glass` buttons and `.glassEffect(.regular.interactive())` capsules in one
// GlassEffectContainer, so a press swells and shimmers them like Messages' and WhatsApp's.
// The avatar stays a React Native view: centred over A's bar, hosted in B's pill.
import {
	Button,
	GlassEffectContainer,
	HStack,
	Image,
	RNHostView,
	Spacer,
	Text,
	VStack,
} from "@expo/ui/swift-ui";
import {
	accessibilityLabel,
	background,
	buttonStyle,
	clipShape,
	font,
	foregroundStyle,
	glassEffect,
	lineLimit,
	onTapGesture,
	padding,
	shapes,
} from "@expo/ui/swift-ui/modifiers";
import { View } from "react-native";
import { ThemedHost } from "@/components/shared/themed-host";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../../parts/xolacer-avatar";
import { COUNTERPART } from "../proto-fixtures";
import { HAS_GLASS } from "./glass";
import {
	IMessageBar as RnIMessage,
	WhatsAppBar as RnWhatsApp,
} from "./header-bars-rn";
import { type BarProps, back, noop } from "./header-shared";

const capsule = glassEffect({
	glass: { interactive: true, variant: "regular" },
	shape: "capsule",
});

function Circle({
	symbol,
	color,
	label,
	onPress,
}: {
	symbol: "chevron.left" | "lifepreserver";
	color: string;
	label: string;
	onPress: () => void;
}) {
	return (
		<Button
			modifiers={[
				buttonStyle("glass"),
				clipShape("circle"),
				accessibilityLabel(label),
			]}
			onPress={onPress}
		>
			<Image
				color={color}
				modifiers={[padding({ vertical: 4 })]}
				size={19}
				systemName={symbol}
			/>
		</Button>
	);
}

export function IMessageBar(props: BarProps) {
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const danger = useTokenColor("danger-ink");
	const faces = useThemeFaces();
	if (!HAS_GLASS) {
		return <RnIMessage {...props} />;
	}
	const pill = props.plain ? `${COUNTERPART.name} ›` : props.sub;
	return (
		<View>
			<ThemedHost matchContents={{ vertical: true }} style={{ width: "100%" }}>
				<GlassEffectContainer spacing={8}>
					<HStack modifiers={[padding({ horizontal: 16 })]}>
						<Button
							modifiers={[buttonStyle("glass"), accessibilityLabel("Back")]}
							onPress={back}
						>
							<HStack modifiers={[padding({ vertical: 5 })]} spacing={6}>
								<Image color={fg} size={19} systemName="chevron.left" />
								<Text
									modifiers={[
										font({ family: faces.semibold, size: 13 }),
										foregroundStyle(fg),
										padding({ horizontal: 7, vertical: 2 }),
										background(`${fg}1A`, shapes.capsule()),
									]}
								>
									3
								</Text>
							</HStack>
						</Button>
						<Spacer />
						<Circle
							color={danger}
							label="Get help"
							onPress={noop}
							symbol="lifepreserver"
						/>
					</HStack>
				</GlassEffectContainer>
			</ThemedHost>
			<View
				className="absolute top-0 right-0 left-0 items-center"
				pointerEvents="box-none"
			>
				<XolacerAvatar id={COUNTERPART.id} name={COUNTERPART.name} size={54} />
				<View className="-mt-2.5">
					<ThemedHost matchContents>
						<Button
							modifiers={[
								buttonStyle("glass"),
								accessibilityLabel(`${COUNTERPART.name}'s profile`),
							]}
							onPress={noop}
						>
							<Text
								modifiers={[
									font({ family: faces.semibold, size: 13 }),
									foregroundStyle(props.quiet ? muted : fg),
								]}
							>
								{pill}
							</Text>
						</Button>
					</ThemedHost>
				</View>
			</View>
		</View>
	);
}

export function WhatsAppBar(props: BarProps) {
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const danger = useTokenColor("danger-ink");
	const faces = useThemeFaces();
	if (!HAS_GLASS) {
		return <RnWhatsApp {...props} />;
	}
	return (
		<ThemedHost matchContents={{ vertical: true }} style={{ width: "100%" }}>
			<GlassEffectContainer spacing={8}>
				<HStack modifiers={[padding({ horizontal: 16 })]} spacing={8}>
					<Circle
						color={fg}
						label="Back"
						onPress={back}
						symbol="chevron.left"
					/>
					<HStack
						modifiers={[
							padding({ bottom: 6, leading: 6, top: 6, trailing: 16 }),
							capsule,
							onTapGesture(noop),
							accessibilityLabel(`${COUNTERPART.name}'s profile`),
						]}
						spacing={10}
					>
						<RNHostView matchContents>
							<XolacerAvatar
								id={COUNTERPART.id}
								name={COUNTERPART.name}
								size={36}
							/>
						</RNHostView>
						<VStack alignment="leading" spacing={1}>
							<Text
								modifiers={[
									font({ family: faces.semibold, size: 16 }),
									foregroundStyle(fg),
									lineLimit(1),
								]}
							>
								{COUNTERPART.name}
							</Text>
							<Text
								modifiers={[
									font({ family: faces.normal, size: 12 }),
									foregroundStyle(muted),
									lineLimit(1),
								]}
							>
								{props.sub}
							</Text>
						</VStack>
					</HStack>
					<Spacer />
					<HStack
						modifiers={[padding({ horizontal: 16, vertical: 12 }), capsule]}
						spacing={20}
					>
						<Button
							modifiers={[
								buttonStyle("borderless"),
								accessibilityLabel("Get help"),
							]}
							onPress={noop}
						>
							<Image color={danger} size={19} systemName="lifepreserver" />
						</Button>
						<Button
							modifiers={[
								buttonStyle("borderless"),
								accessibilityLabel("More"),
							]}
							onPress={noop}
						>
							<Image color={fg} size={19} systemName="ellipsis" />
						</Button>
					</HStack>
				</HStack>
			</GlassEffectContainer>
		</ThemedHost>
	);
}
