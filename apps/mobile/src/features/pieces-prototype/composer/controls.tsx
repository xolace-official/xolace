// PROTOTYPE (#986): controls every composer variant shares. Throwaway.
import { Button, HStack, Image, Menu, Text } from "@expo/ui/swift-ui";
import {
	background,
	font,
	foregroundStyle,
	padding,
	shapes,
} from "@expo/ui/swift-ui/modifiers";
import { router } from "expo-router";
import { ActivityIndicator, Alert, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { LinearGradient } from "@/components/shared/styled";
import { ThemedHost } from "@/components/shared/themed-host";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor, useTokenColors } from "@/lib/use-token-color";
import {
	balanceFor,
	LENGTHS,
	type Length,
	lengthLabel,
	priceOf,
	type ScenarioKey,
} from "./store";

/** A native SwiftUI menu in a capsule: the length (30 s / 1 / 2 / 3 min, price beside each). */
export function LengthMenu({
	value,
	onChange,
	tinted,
}: {
	value: Length;
	onChange: (l: Length) => void;
	tinted?: boolean;
}) {
	const surface = useTokenColor(tinted ? "accent" : "surface-secondary");
	const ink = useTokenColor(tinted ? "accent-foreground" : "foreground");
	return (
		<ThemedHost matchContents>
			<Menu
				label={
					<HStack
						modifiers={[
							padding({ horizontal: 12, vertical: 7 }),
							background(surface, shapes.capsule()),
						]}
						spacing={5}
					>
						<Image color={ink} size={12} systemName="clock" />
						<Text
							modifiers={[
								font({ size: 14, weight: "semibold" }),
								foregroundStyle(ink),
							]}
						>
							{lengthLabel(value)}
						</Text>
						<Image color={ink} size={9} systemName="chevron.down" />
					</HStack>
				}
			>
				{LENGTHS.map((l) => (
					<Button
						key={l}
						label={`${lengthLabel(l)} · ${priceOf(l)} credits`}
						onPress={() => onChange(l)}
						systemImage={l === value ? "checkmark" : undefined}
					/>
				))}
			</Menu>
		</ThemedHost>
	);
}

/** A soft chip, e.g. "+ Lyrics". */
export function Chip({
	label,
	icon,
	on,
	onPress,
}: {
	label: string;
	icon: string;
	on?: boolean;
	onPress: () => void;
}) {
	const ink = useTokenColor(on ? "accent-foreground" : "muted");
	return (
		<PressScale
			className={`flex-row items-center gap-1.5 rounded-full px-3 py-1.5 ${on ? "bg-accent" : "bg-surface-secondary"}`}
			onPress={() => {
				playSoftPress();
				onPress();
			}}
		>
			<Icon color={ink} name={icon as never} size={12} weight="semibold" />
			<AppText
				color={on ? "accentForeground" : "muted"}
				variant="footnote"
				weight="semibold"
			>
				{label}
			</AppText>
		</PressScale>
	);
}

/** The send orb: the composer's one committing action, in the theme's own light. */
export function Orb({
	disabled,
	busy,
	onPress,
	size = 44,
}: {
	disabled?: boolean;
	busy?: boolean;
	onPress: () => void;
	size?: number;
}) {
	const [a, b] = useTokenColors(["accent", "browse-music"]);
	const ink = useTokenColor("accent-foreground");
	return (
		<PressScale
			accessibilityLabel="Make it"
			disabled={disabled || busy}
			onPress={onPress}
			style={{ opacity: disabled ? 0.35 : 1 }}
		>
			<LinearGradient
				className="items-center justify-center"
				colors={[a, b]}
				end={{ x: 0.9, y: 1 }}
				start={{ x: 0.1, y: 0 }}
				style={{ borderRadius: size / 2, height: size, width: size }}
			>
				{busy ? (
					<ActivityIndicator color={ink} />
				) : (
					<Icon color={ink} name="arrow.up" size={size * 0.4} weight="bold" />
				)}
			</LinearGradient>
		</PressScale>
	);
}

/** Price before generate, and the short-on-credits line (#982). */
export function PriceLine({
	length,
	scenario,
}: {
	length: Length;
	scenario: ScenarioKey;
}) {
	const price = priceOf(length);
	const balance = balanceFor(scenario);
	if (price <= balance) {
		return (
			<AppText color="subtle" variant="caption">
				{`${price} credits · you have ${balance}`}
			</AppText>
		);
	}
	const affordable = [...LENGTHS].reverse().find((l) => priceOf(l) <= balance);
	return (
		<PressScale onPress={openPacks}>
			<AppText color="dangerInk" variant="caption" weight="semibold">
				{`You need ${price - balance} more credits`}
				{affordable
					? ` · or make a ${lengthLabel(affordable)} piece (${priceOf(affordable)})`
					: ""}
				{" · Get credits"}
			</AppText>
		</PressScale>
	);
}

export const canAfford = (length: Length, scenario: ScenarioKey) =>
	priceOf(length) <= balanceFor(scenario);

export const openPacks = () =>
	Alert.alert(
		"Credit packs",
		"Here the credit packs sheet talk uses opens (Plus offered there too)."
	);

/** Crisis words: the letters' care sheet, with piece copy (#983). Stand-in Alert. */
export const openCareSheet = () =>
	Alert.alert(
		"I hear you.",
		"These words sound like you're carrying something really heavy. Before we make anything, can we make sure you're okay?",
		[
			{
				onPress: () => router.push("/crisis-resources"),
				text: "Show me who I can talk to",
			},
			{ text: "Breathe with me first" },
			{ text: "Talk to a Xolacer" },
			{ style: "cancel", text: "Not right now" },
		]
	);

/** A refusal, kept in the composer with the maker's words (#983). */
export function RefusalNote({
	kind,
	suggestion,
	onUse,
	onDismiss,
}: {
	kind: "names" | "content";
	suggestion?: string;
	onUse?: () => void;
	onDismiss: () => void;
}) {
	return (
		<View className="gap-2 rounded-tile bg-surface-secondary p-3">
			<AppText variant="footnote">
				{kind === "names"
					? "Our music partner can't use the names of artists, songs or labels, or lines from existing songs. Here's a version that should work:"
					: "I can't make a piece from these words. Change anything you like and try again. Nothing was charged."}
			</AppText>
			{suggestion ? (
				<AppText italic variant="footnote">{`“${suggestion}”`}</AppText>
			) : null}
			<View className="flex-row gap-4">
				{onUse ? (
					<PressScale onPress={onUse}>
						<AppText color="accent" variant="footnote" weight="semibold">
							Use this
						</AppText>
					</PressScale>
				) : null}
				<PressScale onPress={onDismiss}>
					<AppText color="muted" variant="footnote" weight="semibold">
						{onUse ? "Edit mine" : "OK"}
					</AppText>
				</PressScale>
			</View>
		</View>
	);
}

export const PRIVACY_LINE =
	"Your words go to our music partner to make the piece. Keep out anything you wouldn't want stored.";
