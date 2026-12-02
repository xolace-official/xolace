import { View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { AppText } from "@/components/shared/app-text";
import { PLUS_CREDITS_COPY as C } from "../copy";
import { usePlusCreditsScreen } from "../plus-credits-data";

/** Credit packs, bought as on the "More talk time" sheet. None for sale: no section. */
export function PacksSection() {
	const { state, actions } = usePlusCreditsScreen();
	const { packs } = state;
	if (!packs) {
		return null;
	}
	return (
		<View className="mt-7">
			<SectionTitle>{C.packs.title}</SectionTitle>
			<SettingsCard>
				{packs.status ? (
					<View accessibilityLiveRegion="polite" className="px-4 py-3.5">
						<AppText className="text-[16px] leading-[22px]" variant="body">
							{packs.status.line}
						</AppText>
					</View>
				) : null}
				{packs.offers.map((offer, i) => (
					<TileRow
						key={offer.id}
						label={offer.title}
						last={i === packs.offers.length - 1}
						onPress={packs.busy ? undefined : () => actions.buyPack(offer.id)}
						sub={offer.line}
						trail="none"
						value={offer.price}
					/>
				))}
			</SettingsCard>
			<Footnote>{C.packs.footnote}</Footnote>
		</View>
	);
}
