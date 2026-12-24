import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";

/** A kit item card's button: a filled wash for its main action, a quiet link for the rest. */
export function ItemButton({
	className,
	disabled = false,
	label,
	onPress,
	quiet = false,
	says,
	testID,
}: {
	/** Layout only, for one that shares a row (`flex-1`). */
	className?: string;
	/** While another change runs: drawn faded, and a tap does nothing. */
	disabled?: boolean;
	label: string;
	onPress: () => void;
	quiet?: boolean;
	/** What a screen reader says, when `label` is the short form. */
	says?: string;
	testID?: string;
}) {
	return (
		<PressScale
			accessibilityLabel={says ?? label}
			accessibilityRole="button"
			accessibilityState={{ disabled }}
			className={cn(
				"items-center rounded-full px-4 py-2.5",
				quiet ? "border border-border" : "bg-accent-wash",
				disabled && "opacity-50",
				className
			)}
			disabled={disabled}
			onPress={onPress}
			testID={testID}
		>
			<AppText
				color={quiet ? "muted" : "accentInk"}
				numberOfLines={1}
				variant="callout"
				weight="semibold"
			>
				{label}
			</AppText>
		</PressScale>
	);
}
