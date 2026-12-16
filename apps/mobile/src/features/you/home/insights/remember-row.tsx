import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { COPY } from "@/features/you/copy";
import { Surface } from "@/features/you/surface";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";

const C = COPY.insights.remember;

/**
 * The way into What Xolace remembers (#1080). Guesses waiting for a check show as a quiet
 * line and dot here, never as a prompt after a session.
 */
export function RememberRow({
	waiting,
	onPress,
}: {
	waiting: number | undefined;
	onPress: () => void;
}) {
	const subtle = useTokenColor("subtle");
	const line = waiting ? C.waiting(waiting) : C.sub;
	return (
		<PressScale
			accessibilityLabel={`${C.title}. ${line}`}
			accessibilityRole="button"
			card
			haptic={playSoftPress}
			onPress={onPress}
			testID="you-remember-row"
		>
			<Surface className="flex-row items-center gap-3 px-4 py-3.5" radius={22}>
				<View className="flex-1">
					<AppText
						className="text-[14px] leading-[19px]"
						variant="callout"
						weight="semibold"
					>
						{C.title}
					</AppText>
					<AppText
						className="mt-0.5 text-[12.5px] leading-4"
						color={waiting ? undefined : "muted"}
						variant="footnote"
						weight="medium"
					>
						{line}
					</AppText>
				</View>
				{waiting ? (
					<View
						accessibilityElementsHidden
						className="size-2 rounded-full bg-accent"
						importantForAccessibility="no-hide-descendants"
					/>
				) : null}
				<Icon
					color={subtle}
					name={{ android: "chevron_right", ios: "chevron.right" }}
					size={14}
				/>
			</Surface>
		</PressScale>
	);
}
