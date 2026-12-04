import { PIECE_SECTION_WEIGHT_MAX } from "@xolace/backend/shared";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";

const DISABLED_OPACITY = 0.35;

/** A part's length next to the others, 1 to 4 (#1001). */
export function WeightStepper({
	name,
	value,
	onChange,
}: {
	name: string;
	value: number;
	onChange: (weight: number) => void;
}) {
	const fg = useTokenColor("foreground");
	const step = (by: -1 | 1, label: string, icon: "minus" | "plus") => {
		const disabled = by < 0 ? value <= 1 : value >= PIECE_SECTION_WEIGHT_MAX;
		return (
			<PressScale
				accessibilityLabel={label}
				accessibilityState={{ disabled }}
				className="h-7 w-7 items-center justify-center rounded-full bg-surface"
				disabled={disabled}
				hitSlop={4}
				onPress={() => onChange(value + by)}
				style={disabled ? { opacity: DISABLED_OPACITY } : undefined}
			>
				<Icon
					color={fg}
					name={{ android: icon === "minus" ? "remove" : "add", ios: icon }}
					size={10}
					weight="bold"
				/>
			</PressScale>
		);
	};
	return (
		<View className="flex-row items-center gap-1.5">
			{step(-1, C.sectionsSheet.lighter(name), "minus")}
			<AppText className="w-3 text-center" variant="footnote" weight="semibold">
				{value}
			</AppText>
			{step(1, C.sectionsSheet.heavier(name), "plus")}
		</View>
	);
}
