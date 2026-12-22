import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { KindStrip } from "@/components/support-kit/kind-strip";
import { KitCover } from "@/components/support-kit/kit-cover";
import { MakerLine } from "@/components/support-kit/maker-line";
import { RemixLine } from "@/components/support-kit/remix-line";
import type { KitCard as Card } from "@/components/support-kit/support-kit-model";

/** A kit on a rail: cover, name, maker line and its item kinds. */
export function KitCard({
	kit,
	onPress,
	testID,
	width,
}: {
	kit: Card;
	onPress: () => void;
	testID?: string;
	width: number;
}) {
	return (
		<PressScale
			accessibilityLabel={kit.name}
			className="gap-2"
			onPress={onPress}
			style={{ width }}
			testID={testID}
		>
			<KitCover coverKey={kit.coverKey} size={width} />
			<View className="gap-0.5">
				<AppText numberOfLines={1} variant="callout" weight="semibold">
					{kit.name}
				</AppText>
				<MakerLine maker={kit.maker} />
				<RemixLine kit={kit} />
				<KindStrip kinds={kit.itemKinds} />
			</View>
		</PressScale>
	);
}
