// PROTOTYPE (#1191): Xolace's nudge on an item before it's shared. Throwaway.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import type { ProtoItem } from "./fixtures";
import { applyFlag } from "./parts";

export function FlagNote({
	item,
	onChange,
}: {
	item: ProtoItem;
	onChange: (i: ProtoItem) => void;
}) {
	if (!item.flag) {
		return null;
	}
	return (
		<View className="gap-2 rounded-row bg-ember-wash p-3">
			<AppText color="emberInk" variant="footnote">
				{`${item.flag.reason} Try \u201c${item.flag.suggestion}\u201d?`}
			</AppText>
			<View className="flex-row gap-4">
				<PressScale onPress={() => onChange(applyFlag(item))}>
					<AppText color="emberInk" variant="footnote" weight="bold">
						Use that
					</AppText>
				</PressScale>
				<PressScale
					onPress={() => onChange({ ...item, flag: undefined, keptMine: true })}
				>
					<AppText color="emberInk" variant="footnote">
						Keep mine
					</AppText>
				</PressScale>
			</View>
		</View>
	);
}
