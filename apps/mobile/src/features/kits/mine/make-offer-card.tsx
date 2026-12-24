import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { MAKE_KIT } from "../make/copy";
import { useYourKitsScreen } from "./your-kits-data";
import type { MakeOffer } from "./your-kits-model";

const COPY = MAKE_KIT.offer;

/** "Walking, calling Kofi and three more keep helping you": make them a kit. */
export function MakeOfferCard({ offer }: { offer: MakeOffer }) {
	const { actions } = useYourKitsScreen();
	return (
		<View
			className="mx-4 gap-3 rounded-card bg-accent-wash p-4"
			testID="your-kits-offer"
		>
			<AppText color="accentInk" variant="footnote" weight="semibold">
				{COPY.title}
			</AppText>
			<AppText variant="callout">{COPY.body(offer.names, offer.more)}</AppText>
			<GlassButton
				accessibilityRole="button"
				className="h-11 items-center justify-center"
				fill="accent"
				onPress={actions.makeAKit}
				testID="your-kits-make"
			>
				<AppText color="accentForeground" variant="callout" weight="semibold">
					{COPY.button}
				</AppText>
			</GlassButton>
		</View>
	);
}
