import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColors } from "@/lib/use-token-color";
import { RATING } from "./copy";
import { starsAfter } from "./stars-after";

const ALL = [1, 2, 3, 4, 5];
const SIZE = 32;
const SHAPE =
	"M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z";

/** Android's icon font has only outlines, which would tell a chosen star by its colour alone. */
function Star({ color }: { color: string }) {
	return process.env.EXPO_OS === "ios" ? (
		<Icon color={color} name="star.fill" size={SIZE} />
	) : (
		<Svg height={SIZE} viewBox="0 0 24 24" width={SIZE}>
			<Path d={SHAPE} fill={color} />
		</Svg>
	);
}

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
			onAccessibilityAction={({ nativeEvent }) => {
				const next = starsAfter(nativeEvent.actionName, stars);
				if (next !== undefined && !disabled) {
					onChoose(next);
				}
			}}
			testID="rating-stars"
		>
			{/* For TalkBack too it is one thing, not five buttons with no name. */}
			<View
				className="flex-row justify-center"
				importantForAccessibility="no-hide-descendants"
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
							<Star color={lit ? on : off} />
						</PressScale>
					);
				})}
			</View>
		</View>
	);
}
