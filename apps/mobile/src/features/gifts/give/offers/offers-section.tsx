import { View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { AppText } from "@/components/shared/app-text";
import { GIFTS_COPY } from "../../copy";
import { useGiveScreen } from "../give-data";

const C = GIFTS_COPY.give.offers;

/** The credit gift sizes for sale, and how a bought one is going. None for sale: no section. */
export function OffersSection() {
	const { state, actions } = useGiveScreen();
	const { offers, status } = state;
	if (!(offers || status)) {
		return null;
	}
	return (
		<View>
			<SectionTitle>{C.title}</SectionTitle>
			<SettingsCard>
				{status ? (
					<View accessibilityLiveRegion="polite" className="px-4 py-3.5">
						<AppText className="text-[16px] leading-[22px]" variant="body">
							{status}
						</AppText>
					</View>
				) : null}
				{offers?.offers.map((offer, i) => (
					<TileRow
						key={offer.id}
						label={offer.title}
						last={i === offers.offers.length - 1}
						onPress={offers.busy ? undefined : () => actions.buy(offer.id)}
						sub={offer.line}
						trail="none"
						value={offer.price}
					/>
				))}
			</SettingsCard>
			<Footnote>{offers?.footnote ?? C.footnote}</Footnote>
		</View>
	);
}
