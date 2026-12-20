import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { KitCover } from "@/components/support-kit/kit-cover";
import { MakerLine } from "@/components/support-kit/maker-line";
import type { KitCard } from "@/components/support-kit/support-kit-model";
import { useTokenColor } from "@/lib/use-token-color";

const COVER = 48;
const CHEVRON = { android: "chevron_right", ios: "chevron.right" } as const;

/** One kit in a list: its cover, name and maker, opening its page. */
export function KitRow({
	kit,
	onPress,
	testID,
}: {
	kit: KitCard;
	onPress: () => void;
	testID?: string;
}) {
	const subtle = useTokenColor("subtle");
	return (
		<PressScale
			accessibilityLabel={kit.name}
			accessibilityRole="button"
			className="flex-row items-center gap-3 py-2"
			onPress={onPress}
			testID={testID}
		>
			<KitCover coverKey={kit.coverKey} size={COVER} />
			<View className="flex-1 gap-0.5">
				<AppText numberOfLines={1} variant="callout" weight="semibold">
					{kit.name}
				</AppText>
				<MakerLine maker={kit.maker} />
			</View>
			<Icon color={subtle} name={CHEVRON} size={14} />
		</PressScale>
	);
}
