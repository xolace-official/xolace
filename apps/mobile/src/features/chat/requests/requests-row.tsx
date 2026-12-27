import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { countOf } from "../chat-model";
import { COPY } from "../copy";
import { LEAD, Lined } from "../list/lined";

const ICON = {
	android: "person_add",
	ios: "person.crop.circle.badge.plus",
} as const;

/** The way to the requests waiting for a Xolacer, over the chats while there are any. */
export function RequestsRow({
	count,
	needs,
	onPress,
}: {
	count: number;
	/** Xolace can't be reached: another phone may have answered some, so no count is given. */
	needs?: string;
	onPress: () => void;
}) {
	const muted = useTokenColor("muted");
	const shown = countOf(count)?.count;
	if (!shown) {
		return null;
	}
	const title = COPY.list.filters.requests;
	return (
		<PressScale
			accessibilityLabel={
				needs ? `${title}. ${needs}` : COPY.requests.spoken(shown)
			}
			card
			className="min-h-12 flex-row items-center gap-3 pl-4"
			onPress={onPress}
			testID="requests-row"
		>
			<View className="items-center" style={{ width: LEAD }}>
				<Icon color={muted} name={ICON} size={22} />
			</View>
			<Lined>
				<View className="flex-row items-center justify-between gap-2">
					<AppText variant="subhead" weight="semibold">
						{title}
					</AppText>
					{needs ? (
						<AppText className="shrink" color="muted" variant="detail">
							{needs}
						</AppText>
					) : (
						<View className="min-w-5 items-center rounded-full bg-accent px-1.5 py-px">
							<AppText
								color="accentForeground"
								variant="caption"
								weight="semibold"
							>
								{shown}
							</AppText>
						</View>
					)}
				</View>
			</Lined>
		</PressScale>
	);
}
