import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen } from "../kit-page-data";
import { ItemButton } from "./item-button";
import { stepMinutes } from "./plain-item-model";

const COPY = KIT_PAGE.item.plain;

function Step({
	label,
	sign,
	onPress,
}: {
	label: string;
	sign: string;
	onPress: () => void;
}) {
	return (
		<PressScale
			accessibilityLabel={label}
			accessibilityRole="button"
			className="h-10 w-10 items-center justify-center rounded-full border border-border"
			onPress={onPress}
		>
			<AppText variant="headline">{sign}</AppText>
		</PressScale>
	);
}

/** A timer item: start it for their minutes, or change those minutes, which stay theirs. */
export function TimerAction({
	index,
	item,
	minutes,
}: {
	index: number;
	item: KitPageItem;
	minutes: number;
}) {
	const { actions } = useKitPageScreen();
	const [draft, setDraft] = useState<number | null>(null);

	if (draft === null) {
		return (
			<View className="gap-2">
				<ItemButton
					label={COPY.startTimer(minutes)}
					onPress={() => actions.startTimer(item, minutes)}
					testID={`kit-item-timer-${index}`}
				/>
				<ItemButton
					label={COPY.changeMinutes}
					onPress={() => setDraft(minutes)}
					quiet
					testID={`kit-item-minutes-${index}`}
				/>
			</View>
		);
	}
	return (
		<View className="flex-row items-center gap-3">
			<Step
				label={COPY.fewer}
				onPress={() => setDraft(stepMinutes(draft, -1))}
				sign="−"
			/>
			<AppText
				accessibilityLiveRegion="polite"
				center
				className="flex-1"
				variant="headline"
			>
				{COPY.minutes(draft)}
			</AppText>
			<Step
				label={COPY.more}
				onPress={() => setDraft(stepMinutes(draft, 1))}
				sign="+"
			/>
			<ItemButton
				label={COPY.saveMinutes}
				onPress={() => {
					if (draft !== minutes) {
						actions.setTimerMinutes(item, draft);
					}
					setDraft(null);
				}}
				testID={`kit-item-minutes-save-${index}`}
			/>
		</View>
	);
}
