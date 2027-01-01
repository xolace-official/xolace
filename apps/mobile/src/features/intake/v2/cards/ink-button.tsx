import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";

interface Props {
	className?: string;
	disabled?: boolean;
	label: string;
	onPress: () => void;
	/** The quiet look, for an answer that picks nothing. */
	outline?: boolean;
	testID?: string;
}

/** A card's one committing action, in the card's own ink. */
export function InkButton({
	className,
	disabled = false,
	label,
	onPress,
	outline = false,
	testID,
}: Props) {
	return (
		<PressScale
			accessibilityState={{ disabled }}
			card
			className={cn(
				"min-h-[58px] items-center justify-center rounded-full border-continuous px-5 py-2",
				outline
					? "border-[1.5px] border-intake-line"
					: "border-[1.5px] border-intake-ink bg-intake-ink",
				disabled && "opacity-45",
				className
			)}
			disabled={disabled}
			haptic={playSoftPress}
			onPress={onPress}
			testID={testID}
		>
			<AppText
				center
				className={outline ? "text-intake-ink" : "text-intake-on-ink"}
				variant="body"
				weight="semibold"
			>
				{label}
			</AppText>
		</PressScale>
	);
}
