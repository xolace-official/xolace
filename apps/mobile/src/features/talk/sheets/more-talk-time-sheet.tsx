import { router } from "expo-router";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import { useTalkSheets } from "../talk-sheets-data";
import { type MoreTalkOffer, moreTalkTime } from "./more-talk-time-model";
import { SheetChrome, SheetDone } from "./sheet-chrome";

function Offer({
	offer,
	onPress,
}: {
	offer: MoreTalkOffer;
	onPress: () => void;
}) {
	return (
		<View className="mb-3 gap-3 rounded-tile bg-surface-secondary p-4">
			<View className="gap-1">
				<AppText variant="body" weight="semibold">
					{offer.title}
				</AppText>
				<AppText color="muted" variant="footnote">
					{offer.line}
				</AppText>
			</View>
			<GlassButton
				className="h-11 items-center justify-center rounded-full"
				fill="accent"
				onPress={onPress}
			>
				<AppText color="accentForeground" variant="subhead" weight="semibold">
					{offer.cta}
				</AppText>
			</GlassButton>
		</View>
	);
}

/** Opened with too few credits to talk (#967); packs join Plus in #968. */
export function MoreTalkTimeSheet() {
	const { state, actions } = useTalkSheets();
	const sheet = moreTalkTime(state.plus);
	return (
		<SheetChrome sub={sheet.sub} title={sheet.title}>
			{sheet.offers.map((offer) => (
				<Offer key={offer.kind} offer={offer} onPress={actions.openPlus} />
			))}
			{sheet.offers.length > 0 ? (
				<PressScale
					accessibilityRole="button"
					className="h-11 items-center justify-center"
					onPress={() => router.back()}
				>
					<AppText color="subtle" variant="subhead" weight="semibold">
						{sheet.done}
					</AppText>
				</PressScale>
			) : (
				<View className="mt-[5px]">
					<SheetDone label={sheet.done} />
				</View>
			)}
		</SheetChrome>
	);
}
