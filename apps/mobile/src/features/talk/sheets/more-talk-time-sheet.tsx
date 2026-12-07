import { router } from "expo-router";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import { useTalkSheets } from "../talk-sheets-data";
import {
	type MoreTalkOffer,
	type MoreTalkTime,
	moreTalkTime,
} from "./more-talk-time-model";
import { SheetChrome, SheetDone } from "./sheet-chrome";

function Offer({
	offer,
	busy,
	onPress,
}: {
	offer: MoreTalkOffer;
	busy: boolean;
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
				accessibilityState={{ busy: offer.pending, disabled: busy }}
				className="h-11 items-center justify-center rounded-full"
				disabled={busy}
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

/** How a bought pack is going: processing, arrived, or on its way. Never an error. */
function Status({ status }: { status: NonNullable<MoreTalkTime["status"]> }) {
	return (
		<View
			accessibilityLiveRegion="polite"
			className="mb-3 rounded-tile bg-surface-secondary p-4"
		>
			<AppText variant="body">{status.line}</AppText>
		</View>
	);
}

/** Opened with too few credits to talk (#967): Plus and credit packs (#968). */
export function MoreTalkTimeSheet() {
	const { state, actions } = useTalkSheets();
	const sheet = moreTalkTime(state);
	return (
		<SheetChrome sub={sheet.sub} title={sheet.title}>
			{sheet.status ? <Status status={sheet.status} /> : null}
			{sheet.offers.map((offer) => (
				<Offer
					busy={sheet.busy}
					key={offer.id}
					offer={offer}
					onPress={
						offer.kind === "plus"
							? actions.openPlus
							: () => actions.buyPack(offer.id)
					}
				/>
			))}
			{sheet.giftLink ? (
				<PressScale
					accessibilityRole="link"
					className="h-11 items-center justify-center"
					disabled={sheet.busy}
					onPress={actions.giveGift}
				>
					<AppText color="accentInk" variant="subhead" weight="semibold">
						{sheet.giftLink}
					</AppText>
				</PressScale>
			) : null}
			{sheet.offers.length > 0 ? (
				<PressScale
					accessibilityRole="button"
					className="h-11 items-center justify-center"
					disabled={sheet.busy}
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
