import { useEffect, useRef } from "react";
import { ScrollView, type ScrollViewInstance } from "react-native";
import { GiftCard } from "./card/gift-card";
import { useGiveScreen } from "./give-data";
import { GivenSection } from "./given/given-section";
import { OffersSection } from "./offers/offers-section";

/** Settings › Give a gift (#1024): buy credits for someone else, get the code and link, find past gifts again. */
export function GiveScreen() {
	const { state } = useGiveScreen();
	const scroll = useRef<ScrollViewInstance>(null);
	const shown = state.card?.id;

	// A gift picked from the list, or just made, shows in the card at the top.
	useEffect(() => {
		if (shown) {
			scroll.current?.scrollTo({ animated: true, y: 0 });
		}
	}, [shown]);

	return (
		<ScrollView
			className="bg-background"
			contentContainerClassName="pt-3 pb-10"
			contentInsetAdjustmentBehavior="automatic"
			ref={scroll}
		>
			<GiftCard />
			<OffersSection />
			<GivenSection />
		</ScrollView>
	);
}
