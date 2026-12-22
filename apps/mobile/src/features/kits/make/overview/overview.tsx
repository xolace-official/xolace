import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { PressScale } from "@/components/shared/press-scale";
import { KitCover } from "@/components/support-kit/kit-cover";
import { MAKE_KIT } from "../copy";
import { type MakeKitState, useMakeKitScreen } from "../make-data";
import { whatsMissing } from "../make-model";
import { StepCards } from "./step-cards";

const COPY = MAKE_KIT.overview;
const COVER = 72;

/** The whole draft: open any card, walk through all four, or save it as it is. */
export function Overview({
	making,
}: {
	making: Extract<MakeKitState, { phase: "making" }>;
}) {
	const { actions } = useMakeKitScreen();
	const { kit, needs, saving } = making;
	const missing = whatsMissing(kit);
	return (
		<>
			<ScrollView
				contentContainerClassName="gap-3 px-gutter pt-4 pb-8"
				contentInsetAdjustmentBehavior="automatic"
				testID="make-kit-overview"
			>
				<View className="items-center gap-2 pb-2">
					<KitCover coverKey={kit.coverKey} size={COVER} />
					<AppText center variant="title">
						{kit.name || COPY.nameIt}
					</AppText>
					<AppText center color="muted" variant="footnote">
						{(kit.wordsChecked ? COPY.drafted : COPY.undrafted)[kit.from]}
					</AppText>
				</View>
				<StepCards kit={kit} needs={needs} />
			</ScrollView>
			<View className="gap-3 border-separator border-t bg-background px-gutter pt-3 pb-safe-offset-3">
				{missing ? (
					<AppText center color="muted" variant="footnote">
						{missing.say}
					</AppText>
				) : null}
				<CtaButton
					accessibilityLabel={COPY.save}
					busy={saving}
					disabled={missing !== null || saving}
					label={saving ? COPY.saving : COPY.save}
					onPress={actions.save}
				/>
				<PressScale
					accessibilityRole="button"
					className="items-center py-1"
					onPress={actions.walk}
					testID="make-kit-walk"
				>
					<AppText color="accentInk" variant="callout" weight="semibold">
						{COPY.walk}
					</AppText>
				</PressScale>
			</View>
		</>
	);
}
