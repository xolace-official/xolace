import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { COPY } from "@/features/you/copy";
import { Surface } from "@/features/you/surface";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";

const C = COPY.insights.kits;

/** The way into "Your kits" (#1234). Hidden while kits are switched off. */
export function KitsRow({
	added,
	onPress,
}: {
	added: number;
	onPress: () => void;
}) {
	const subtle = useTokenColor("subtle");
	const line = added > 0 ? C.added(added) : C.none;
	return (
		<PressScale
			accessibilityLabel={`${C.title}. ${line}`}
			accessibilityRole="button"
			card
			haptic={playSoftPress}
			onPress={onPress}
			testID="you-kits-row"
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
						color="muted"
						variant="footnote"
						weight="medium"
					>
						{line}
					</AppText>
				</View>
				<Icon
					color={subtle}
					name={{ android: "chevron_right", ios: "chevron.right" }}
					size={14}
				/>
			</Surface>
		</PressScale>
	);
}
