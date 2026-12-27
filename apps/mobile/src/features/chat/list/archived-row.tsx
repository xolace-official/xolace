import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { ACT_ICON } from "../acts/acts";
import { countOf } from "../chat-model";
import { COPY } from "../copy";
import { LEAD, Lined } from "../lined";

/** The way to the archived chats, over the others while there are any. */
export function ArchivedRow({
	count,
	onPress,
}: {
	count: number;
	onPress: () => void;
}) {
	const muted = useTokenColor("muted");
	const shown = countOf(count)?.count;
	if (!shown) {
		return null;
	}
	return (
		<PressScale
			accessibilityLabel={COPY.archived.spoken(shown)}
			card
			className="min-h-12 flex-row items-center gap-3 pl-4"
			onPress={onPress}
			testID="archived-row"
		>
			<View className="items-center" style={{ width: LEAD }}>
				<Icon color={muted} name={ACT_ICON.archive} size={22} />
			</View>
			<Lined>
				<View className="flex-row items-center justify-between">
					<AppText variant="subhead" weight="semibold">
						{COPY.archived.title}
					</AppText>
					<AppText color="muted" variant="detail">
						{shown}
					</AppText>
				</View>
			</Lined>
		</PressScale>
	);
}
