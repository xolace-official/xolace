import {
	Button,
	GlassEffectContainer,
	HStack,
	Image,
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
	padding,
	shapes,
} from "@expo/ui/swift-ui/modifiers";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { goBack } from "@/components/shared/back-button";
import { ThemedHost } from "@/components/shared/themed-host";
import { VERIFIED } from "@/components/shared/xolace-mark";
import { clearOf } from "@/design/clear-of";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { MUTED_ICON } from "../../acts/acts";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";
import { backLabel } from "./back-label";
import { type NamePillProps, OPENS, SolidBar, SolidName } from "./solid-bar";

const GLASS = isLiquidGlassAvailable();
const FULL_WIDTH = { width: "100%" } as const;

export function Bar() {
	return GLASS ? <GlassBar /> : <SolidBar />;
}

export function NamePill(props: NamePillProps) {
	return GLASS ? <GlassName {...props} /> : <SolidName {...props} />;
}

function GlassBar() {
	const { actions, state } = useThreadScreen();
	const foreground = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	return (
		<ThemedHost matchContents={{ vertical: true }} style={FULL_WIDTH}>
			<GlassEffectContainer spacing={8}>
				<HStack modifiers={[padding({ horizontal: 16 })]}>
					{state.elsewhere?.count ? (
						<BackWithCount
							count={state.elsewhere.count}
							label={backLabel(state.elsewhere)}
						/>
					) : (
						<Circle
							color={foreground}
							label={COPY.header.back}
							onPress={goBack}
							symbol="chevron.left"
						/>
					)}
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

function BackWithCount({ count, label }: { count: string; label: string }) {
	const foreground = useTokenColor("foreground");
	const faces = useThemeFaces();
	return (
		<Button
			modifiers={[buttonStyle("glass"), accessibilityLabel(label)]}
			onPress={goBack}
		>
			<HStack modifiers={[padding({ vertical: 4 })]} spacing={6}>
				<Image color={foreground} size={19} systemName="chevron.left" />
				<Text
					modifiers={[
						font({ family: faces.semibold, size: 13 }),
						foregroundStyle(foreground),
						padding({ horizontal: 7, vertical: 2 }),
						background(clearOf(foreground, 0.1), shapes.capsule()),
					]}
				>
					{count}
				</Text>
			</HStack>
		</Button>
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

function GlassName({
	muted: isMuted,
	name,
	official,
	opens,
	subtitle,
}: NamePillProps) {
	const foreground = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const accent = useTokenColor("accent");
	const faces = useThemeFaces();
	return (
		<ThemedHost matchContents>
			<VStack
				modifiers={[
					padding({ horizontal: 12, vertical: 6 }),
					glassEffect({ glass: { variant: "regular" }, shape: "capsule" }),
				]}
				spacing={0}
			>
				<HStack spacing={4}>
					<Text
						modifiers={[
							font({ family: faces.semibold, size: 13 }),
							foregroundStyle(foreground),
							lineLimit(1),
						]}
					>
						{name}
					</Text>
					{official ? (
						<Image color={accent} size={11} systemName={VERIFIED.ios} />
					) : null}
					{isMuted ? (
						<Image color={muted} size={10} systemName={MUTED_ICON.ios} />
					) : null}
					{opens ? (
						<Image color={muted} size={10} systemName={OPENS.ios} />
					) : null}
				</HStack>
				{subtitle ? (
					<Text
						modifiers={[
							font({ family: faces.normal, size: 11 }),
							foregroundStyle(muted),
							lineLimit(1),
						]}
					>
						{subtitle}
					</Text>
				) : null}
			</VStack>
		</ThemedHost>
	);
}
