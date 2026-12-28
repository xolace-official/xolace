import { View } from "react-native";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColors } from "@/lib/use-token-color";
import { RATING } from "./copy";
import { starsAfter } from "./stars-after";

const ICON = { android: "star", ios: "star.fill" } as const;
const ALL = [1, 2, 3, 4, 5];
const SIZE = 32;
/** `activate` does nothing: a double tap would otherwise press the star in the middle. */
const ACTIONS = [
	{ name: "increment" },
	{ name: "decrement" },
	{ name: "activate" },
] as const;

/** One to five. To a screen reader it is one thing, which they swipe up and down to set. */
export function Stars({
	disabled,
	onChoose,
	stars,
}: {
	disabled: boolean;
	onChoose: (stars: number) => void;
	stars?: number;
}) {
	const [on, off] = useTokenColors(["warning", "muted"]);
	return (
		<View
			accessibilityActions={ACTIONS}
			accessibilityLabel={RATING.stars.label}
			accessibilityRole="adjustable"
			accessibilityState={{ disabled }}
			accessibilityValue={{
				text: stars === undefined ? RATING.stars.none : RATING.stars.of(stars),
			}}
			accessible
			className="flex-row justify-center"
			onAccessibilityAction={({ nativeEvent }) => {
				const next = starsAfter(nativeEvent.actionName, stars);
				if (next !== undefined && !disabled) {
					onChoose(next);
				}
			}}
			testID="rating-stars"
		>
			{ALL.map((star) => {
				const lit = stars !== undefined && star <= stars;
				return (
					<PressScale
						className={cn("px-1.5 py-2", !lit && "opacity-30")}
						disabled={disabled}
						haptic={playSoftPress}
						key={star}
						onPress={() => onChoose(star)}
						testID={`rating-star-${star}`}
					>
						<Icon color={lit ? on : off} name={ICON} size={SIZE} />
					</PressScale>
				);
			})}
		</View>
	);
}
