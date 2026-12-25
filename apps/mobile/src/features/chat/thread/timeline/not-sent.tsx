import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { tap } from "@/lib/haptics";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";

/** With the text's own height, a 44-point target. */
const REACH = { bottom: 14, left: 8, right: 8, top: 14 };

/** Under a message the server refused: why, and what can be done with it. */
export function NotSent({
	id,
	reason,
	text,
}: {
	id: string;
	reason: string;
	text: string;
}) {
	const { actions } = useThreadScreen();
	return (
		<View className="mt-1 mb-2 max-w-[78%] items-end">
			{/* The message above says this too, to a screen reader. */}
			<AppText
				accessibilityElementsHidden
				className="text-right text-[12px]"
				color="muted"
				importantForAccessibility="no"
				variant="caption"
			>
				<AppText color="dangerInk" variant="caption" weight="semibold">
					{COPY.notSent.label}
				</AppText>
				{` · ${reason}`}
			</AppText>
			<View className="mt-2 mb-1 flex-row gap-6">
				<Action
					label={COPY.notSent.copy}
					onPress={() => actions.copy(text)}
					testID="not-sent-copy"
				/>
				<Action
					label={COPY.notSent.delete}
					onPress={() => actions.deleteNotSent(id)}
					testID="not-sent-delete"
				/>
			</View>
		</View>
	);
}

function Action({
	label,
	onPress,
	testID,
}: {
	label: string;
	onPress: () => void;
	testID: string;
}) {
	return (
		<PressScale haptic={tap} hitSlop={REACH} onPress={onPress} testID={testID}>
			<AppText className="text-[13px]" variant="caption" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
}
