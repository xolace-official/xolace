import { ActivityIndicator } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";

/** The sheet's one committing button. Its label wraps at large text. */
export function FooterButton({
	busy = false,
	disabled = false,
	label,
	needs,
	onPress,
	testID,
}: {
	busy?: boolean;
	/** Something is still to be chosen, or is on its way. */
	disabled?: boolean;
	label: string;
	needs?: string;
	onPress: () => void;
	testID: string;
}) {
	const spinner = useTokenColor("accent-foreground");
	const greyed = disabled || needs !== undefined;
	const off = busy || greyed;
	return (
		<GlassButton
			accessibilityHint={needs}
			accessibilityLabel={label}
			accessibilityState={{ busy, disabled: off }}
			className={cn(
				"min-h-14 items-center justify-center px-6 py-2",
				greyed && "opacity-50"
			)}
			disabled={off}
			fill="accent"
			haptic={playSoftPress}
			onPress={onPress}
			testID={testID}
		>
			{busy ? (
				<ActivityIndicator color={spinner} />
			) : (
				<AppText
					center
					color="accentForeground"
					variant="body"
					weight="semibold"
				>
					{label}
				</AppText>
			)}
		</GlassButton>
	);
}
