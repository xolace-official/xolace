import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";

const ICON_SIZE = 12;
const DISABLED_OPACITY = 0.4;

/** Draft for me's sparkles and test id (#1000), one tap or a menu. */
export const DRAFT_CHIP = {
	icon: { android: "auto_awesome", ios: "sparkles" } as IconName,
	testID: "piece-draft-chip",
};

type Look = { label: string; icon: IconName; on?: boolean; disabled?: boolean };

/** The capsule every chip wears: accent when on, dimmed when off. */
const capsule = ({
	on = false,
	disabled = false,
}: Omit<Look, "label" | "icon">) => ({
	className: cn(
		"flex-row items-center gap-1.5 rounded-full px-3 py-1.5",
		on ? "bg-accent" : "bg-surface-secondary"
	),
	style: disabled ? { opacity: DISABLED_OPACITY } : undefined,
});

/** What a chip draws, with nothing to press: a native menu's label wears it. */
export function ChipFace({ label, icon, on, disabled }: Look) {
	return (
		<View
			accessibilityElementsHidden
			accessible={false}
			importantForAccessibility="no-hide-descendants"
			{...capsule({ disabled, on })}
		>
			<ChipInside icon={icon} label={label} on={on} />
		</View>
	);
}

function ChipInside({ label, icon, on = false }: Look) {
	const ink = useTokenColor(on ? "accent-foreground" : "muted");
	return (
		<>
			<Icon color={ink} name={icon} size={ICON_SIZE} weight="semibold" />
			<AppText
				color={on ? "accentForeground" : "muted"}
				variant="footnote"
				weight="semibold"
			>
				{label}
			</AppText>
		</>
	);
}

/** A soft chip on the composer, e.g. "+ Lyrics" (#1000). */
export function Chip({
	label,
	icon,
	on = false,
	disabled = false,
	onPress,
	accessibilityHint,
	testID,
}: Look & {
	onPress?: () => void;
	accessibilityHint?: string;
	testID?: string;
}) {
	return (
		<PressScale
			accessibilityHint={accessibilityHint}
			accessibilityLabel={label}
			accessibilityState={{ disabled, selected: on }}
			disabled={disabled}
			haptic={playSoftPress}
			onPress={onPress}
			testID={testID}
			{...capsule({ disabled, on })}
		>
			<ChipInside icon={icon} label={label} on={on} />
		</PressScale>
	);
}
