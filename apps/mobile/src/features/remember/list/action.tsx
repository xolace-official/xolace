import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";

/** A small pill button for an action on the screen: plain, accent or danger. */
export function Action({
	accessibilityLabel,
	label,
	onPress,
	testID,
	tone = "plain",
	disabled = false,
}: {
	/** When the label alone doesn't say what it acts on. */
	accessibilityLabel?: string;
	label: string;
	onPress: () => void;
	testID: string;
	tone?: "plain" | "accent" | "danger";
	disabled?: boolean;
}) {
	return (
		<PressScale
			accessibilityLabel={accessibilityLabel}
			accessibilityRole="button"
			accessibilityState={{ disabled }}
			className={cn(
				"h-9 justify-center rounded-[18px] px-3.5",
				tone === "accent" ? "bg-accent-wash" : "bg-foreground/6",
				disabled && "opacity-50"
			)}
			disabled={disabled}
			haptic={playSoftPress}
			onPress={onPress}
			testID={testID}
		>
			<AppText
				className={cn(
					"text-[14px]",
					tone === "danger" && "text-danger",
					tone === "accent" && "text-accent"
				)}
				variant="callout"
				weight="semibold"
			>
				{label}
			</AppText>
		</PressScale>
	);
}
