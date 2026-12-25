import {
	Button,
	GlassEffectContainer,
	HStack,
	Image,
	Spacer,
	Text,
} from "@expo/ui/swift-ui";
import {
	accessibilityLabel,
	buttonStyle,
	clipShape,
	font,
	foregroundStyle,
	glassEffect,
	lineLimit,
	padding,
} from "@expo/ui/swift-ui/modifiers";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { goBack } from "@/components/shared/back-button";
import { ThemedHost } from "@/components/shared/themed-host";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";
import { SolidBar, SolidName } from "./solid-bar";

const GLASS = isLiquidGlassAvailable();
const FULL_WIDTH = { width: "100%" } as const;

export function Bar() {
	return GLASS ? <GlassBar /> : <SolidBar />;
}

export function NamePill({ name }: { name: string }) {
	return GLASS ? <GlassName name={name} /> : <SolidName name={name} />;
}

function GlassBar() {
	const { actions } = useThreadScreen();
	const foreground = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	return (
		<ThemedHost matchContents={{ vertical: true }} style={FULL_WIDTH}>
			<GlassEffectContainer spacing={8}>
				<HStack modifiers={[padding({ horizontal: 16 })]}>
					<Circle
						color={foreground}
						label={COPY.header.back}
						onPress={goBack}
						symbol="chevron.left"
					/>
					<Spacer />
					<Circle
						color={danger}
						label={COPY.help}
						onPress={actions.openHelp}
						symbol="lifepreserver"
					/>
				</HStack>
			</GlassEffectContainer>
		</ThemedHost>
	);
}

function Circle({
	color,
	label,
	onPress,
	symbol,
}: {
	color: string;
	label: string;
	onPress: () => void;
	symbol: "chevron.left" | "lifepreserver";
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

function GlassName({ name }: { name: string }) {
	const foreground = useTokenColor("foreground");
	const faces = useThemeFaces();
	return (
		<ThemedHost matchContents>
			<Text
				modifiers={[
					font({ family: faces.semibold, size: 13 }),
					foregroundStyle(foreground),
					lineLimit(1),
					padding({ horizontal: 12, vertical: 6 }),
					glassEffect({ glass: { variant: "regular" }, shape: "capsule" }),
				]}
			>
				{name}
			</Text>
		</ThemedHost>
	);
}
