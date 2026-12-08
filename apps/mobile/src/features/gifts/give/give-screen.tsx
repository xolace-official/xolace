import { ScrollView, View } from "react-native";
import { CareSheet } from "@/components/shared/care-sheet";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { GIFTS_COPY } from "../copy";
import { GiftCard } from "./card/gift-card";
import { useGiveScreen } from "./give-data";
import { GivenSection } from "./given/given-section";
import { useGivenScroll } from "./given/use-given-scroll";
import { OffersSection } from "./offers/offers-section";
import { SignSection } from "./sign/sign-section";

/**
 * Settings › Give a gift (#1024): sign it if they like (#1026), buy credits
 * for someone else, get the code and link, find past gifts again.
 * `toGiven` opens it at "Gifts you've given" (a claimed gift's push, #1032):
 * one key per tap, so a second tap scrolls there again.
 */
export function GiveScreen({ toGiven }: { toGiven?: string }) {
	const { state, actions } = useGiveScreen();
	const reduced = useEffectiveReducedMotion();
	const given = useGivenScroll(toGiven);
	// A fragment, not a wrapping View: the ScrollView must be the screen's
	// first child for the iOS large title to collapse as it scrolls.
	return (
		<>
			<ScrollView
				automaticallyAdjustKeyboardInsets
				className="bg-background"
				contentContainerClassName="pt-3 pb-10"
				contentInsetAdjustmentBehavior="automatic"
				keyboardDismissMode="interactive"
				keyboardShouldPersistTaps="handled"
				{...given.scrollProps}
			>
				<GiftCard />
				<SignSection />
				<OffersSection />
				<View onLayout={given.onSectionLayout}>
					<GivenSection />
				</View>
			</ScrollView>
			{/* A note that read as a crisis (#1026): nothing bought, the words kept. */}
			<CareSheet
				copy={GIFTS_COPY.give.care}
				from="gift"
				onClose={actions.closeCare}
				onLeave={actions.closeCare}
				open={state.care}
				reduced={reduced}
			/>
		</>
	);
}
