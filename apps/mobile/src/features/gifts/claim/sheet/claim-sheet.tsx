import {
	ActivityIndicator,
	ScrollView,
	useWindowDimensions,
	View,
} from "react-native";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { Loading } from "@/components/shared/loading";
import { useTokenColors } from "@/lib/use-token-color";
import { GIFTS_ICONS } from "../../copy";
import { useClaimSheet } from "../claim-data";

/** The most of the screen's height a gift's note takes before it scrolls. */
const NOTE_MAX_SHARE = 0.3;

/** The claim sheet (#1025): what the gift gives, then claimed; or why it can't be. */
export function ClaimSheet() {
	const { state, actions } = useClaimSheet();
	const { view } = state;
	const [accent] = useTokenColors(["accent"]);
	// A note of many short lines, or at a large text size, scrolls in its
	// box so the buttons under it stay on the sheet.
	const { height } = useWindowDimensions();
	return (
		<View className="gap-5 px-6 pt-9 pb-8">
			<View accessibilityLiveRegion="polite" className="items-center gap-2">
				<Icon color={accent} name={GIFTS_ICONS.gift} size={36} />
				<AppText className="text-center" variant="title" weight="semibold">
					{view.title}
				</AppText>
				{view.loading ? (
					<Loading className="py-4">
						<ActivityIndicator />
					</Loading>
				) : null}
				{view.line ? (
					<AppText className="text-center text-foreground/65" variant="body">
						{view.line}
					</AppText>
				) : null}
			</View>
			{view.note ? (
				<ScrollView
					accessibilityLabel={view.spokenNote ?? undefined}
					accessible
					className="grow-0 rounded-row bg-foreground/5"
					contentContainerClassName="px-4 py-3.5"
					style={{ maxHeight: height * NOTE_MAX_SHARE }}
				>
					<AppText className="text-center" italic variant="body">
						{view.note}
					</AppText>
				</ScrollView>
			) : null}
			<View className="gap-2.5">
				{view.primary ? (
					<SheetButton
						busy={view.busy}
						label={view.primary.label}
						onPress={actions[view.primary.action]}
						primary
					/>
				) : null}
				{view.secondary ? (
					<SheetButton
						disabled={view.secondary.disabled}
						label={view.secondary.label}
						onPress={actions[view.secondary.action]}
					/>
				) : null}
			</View>
		</View>
	);
}
