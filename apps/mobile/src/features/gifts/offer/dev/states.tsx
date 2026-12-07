import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import type { DevState } from "@/dev/dev-state";
import { GiftOfferCard } from "../gift-offer-card";
import type { DueGiftOffer } from "../gift-offer-model";

/** No header: the card sits at the top, where the live host draws it over every screen. */
const OPTIONS = { headerShown: false };

/** The card over a plain screen; a tap opens Give a gift, as the host's does. Nothing is recorded. */
function FixtureOffer({ offer }: { offer: DueGiftOffer }) {
	const [round, setRound] = useState(0);
	const [shown, setShown] = useState(true);
	return (
		<View className="flex-1 items-center justify-center bg-background">
			<PressScale
				accessibilityRole="button"
				className="min-h-[50px] justify-center px-4"
				onPress={() => {
					setRound(round + 1);
					setShown(true);
				}}
			>
				<AppText variant="body" weight="semibold">
					Show the card again
				</AppText>
			</PressScale>
			{shown ? (
				<GiftOfferCard
					key={round}
					offer={offer}
					onDismiss={() => undefined}
					onGone={() => setShown(false)}
					onOpen={() => router.push("/settings/gifts")}
				/>
			) : null}
		</View>
	);
}

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "offer-letter-sent",
		options: OPTIONS,
		Screen: () => (
			<FixtureOffer offer={{ moment: "letter_sent", season: null }} />
		),
		title: "Gift offer, just after sending a letter",
	},
	{
		id: "offer-paid-recently",
		options: OPTIONS,
		Screen: () => (
			<FixtureOffer offer={{ moment: "paid_recently", season: null }} />
		),
		title: "Gift offer, a few days after paying",
	},
	{
		id: "offer-december",
		options: OPTIONS,
		Screen: () => (
			<FixtureOffer
				offer={{ moment: "gifting_season", season: "december_holidays" }}
			/>
		),
		title: "Gift offer, the December holidays",
	},
	{
		id: "offer-mothers-day",
		options: OPTIONS,
		Screen: () => (
			<FixtureOffer
				offer={{ moment: "gifting_season", season: "mothers_day" }}
			/>
		),
		title: "Gift offer, Mother's Day",
	},
];
