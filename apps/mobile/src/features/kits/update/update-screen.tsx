import {
	ActivityIndicator,
	ScrollView,
	useWindowDimensions,
	View,
} from "react-native";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { UncheckedLine } from "@/components/support-kit/unchecked-line";
import { KIT_UPDATE } from "./copy";
import { useUpdateScreen } from "./update-data";
import { UpdateItem } from "./update-item";
import { updateLine } from "./update-model";

/** The items' share of the window: the buttons under them always show. */
const LIST = 0.45;

/**
 * What a kit's newer version would change, from its badge in Your kits (#1243):
 * a line of counts, every item with the maker's words, then Update or Not now.
 */
export function UpdateScreen() {
	const { actions, state } = useUpdateScreen();
	const { height } = useWindowDimensions();
	if (state.phase === "loading") {
		return (
			<View className="items-center px-gutter py-10">
				<Loading>
					<ActivityIndicator accessibilityLabel={KIT_UPDATE.loading} />
				</Loading>
			</View>
		);
	}
	if (state.phase === "none") {
		return (
			<AppText center className="px-gutter py-10" variant="body">
				{KIT_UPDATE.none}
			</AppText>
		);
	}
	const { summary, updating, useMakersFor } = state;
	return (
		<View className="gap-5 px-gutter pt-8 pb-6" testID="kit-update-sheet">
			<View className="gap-2">
				<AppText accessibilityRole="header" center variant="headline">
					{KIT_UPDATE.title(summary.name)}
				</AppText>
				<AppText
					center
					color="muted"
					testID="kit-update-line"
					variant="callout"
				>
					{updateLine(summary.items)}
				</AppText>
			</View>
			{summary.items.length > 0 ? (
				<ScrollView
					contentContainerClassName="gap-3"
					style={{ flexGrow: 0, maxHeight: height * LIST }}
				>
					{summary.items.map((row, i) => (
						<UpdateItem
							index={i}
							key={`${row.change}-${row.item.itemKey}`}
							onToggle={() => actions.toggleMakers(row.item.itemKey)}
							row={row}
							takesMakers={useMakersFor.includes(row.item.itemKey)}
						/>
					))}
				</ScrollView>
			) : null}
			{summary.linkOnly ? <UncheckedLine center /> : null}
			<View className="gap-3">
				<CtaButton
					busy={updating}
					disabled={updating}
					label={updating ? KIT_UPDATE.updating : KIT_UPDATE.update}
					onPress={actions.update}
					testID="kit-update-apply"
				/>
				<PressScale
					accessibilityRole="button"
					className="items-center py-2"
					disabled={updating}
					onPress={actions.notNow}
					testID="kit-update-not-now"
				>
					<AppText color="muted" variant="callout" weight="semibold">
						{KIT_UPDATE.notNow}
					</AppText>
				</PressScale>
			</View>
		</View>
	);
}
