import { ScrollView } from "react-native";
import { GiftCard } from "./card/gift-card";
import { GivenSection } from "./given/given-section";
import { OffersSection } from "./offers/offers-section";

/** Settings › Give a gift (#1024): buy credits for someone else, get the code and link, find past gifts again. */
export function GiveScreen() {
	return (
		<ScrollView
			className="bg-background"
			contentContainerClassName="pt-3 pb-10"
			contentInsetAdjustmentBehavior="automatic"
		>
			<GiftCard />
			<OffersSection />
			<GivenSection />
		</ScrollView>
	);
}
