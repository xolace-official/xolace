import { View } from "react-native";
import { SettingsCard } from "@/components/settings-kit/parts";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { AppText } from "@/components/shared/app-text";
import { GIFTS_COPY } from "../../copy";
import { useGiveScreen } from "../give-data";

const C = GIFTS_COPY.give.ready;

/** The gift just bought, or one picked from the list: its code to read out, its link, and ways to send them. */
export function GiftCard() {
	const { state, actions } = useGiveScreen();
	const { card } = state;
	if (!card) {
		return null;
	}
	return (
		<SettingsCard className="mb-7 gap-3 px-5 py-5">
			<View accessibilityLiveRegion="polite" className="gap-1">
				<AppText variant="headline" weight="semibold">
					{card.title}
				</AppText>
				<AppText className="text-foreground/60" variant="footnote">
					{card.line}
				</AppText>
			</View>
			<AppText
				accessibilityLabel={card.spokenCode}
				className="py-1 text-center tracking-[3px]"
				selectable
				variant="title"
				weight="semibold"
			>
				{card.code}
			</AppText>
			<AppText
				className="text-center text-foreground/60"
				selectable
				variant="footnote"
			>
				{card.link}
			</AppText>
			<View className="gap-2.5 pt-1">
				<SheetButton
					label={C.share}
					onPress={() => actions.share(card.id)}
					primary
				/>
				<SheetButton label={C.copy} onPress={() => actions.copyCode(card.id)} />
			</View>
		</SettingsCard>
	);
}
