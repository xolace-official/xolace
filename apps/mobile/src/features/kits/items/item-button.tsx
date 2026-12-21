import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";

/** A kit item card's button: a filled wash for its main action, a quiet link for the rest. */
export function ItemButton({
	disabled = false,
	label,
	onPress,
	quiet = false,
	testID,
}: {
	/** While another change runs: drawn faded, and a tap does nothing. */
	disabled?: boolean;
	label: string;
	onPress: () => void;
	quiet?: boolean;
	testID?: string;
}) {
	return (
		<PressScale
			accessibilityLabel={label}
			accessibilityRole="button"
			accessibilityState={{ disabled }}
			className={cn(
				"items-center rounded-full px-4 py-2.5",
				quiet ? "border border-border" : "bg-accent-wash",
				disabled && "opacity-50"
			)}
			disabled={disabled}
			onPress={onPress}
			testID={testID}
		>
			<AppText
				color={quiet ? "muted" : "accentInk"}
				variant="callout"
				weight="semibold"
			>
				{label}
			</AppText>
		</PressScale>
	);
}
