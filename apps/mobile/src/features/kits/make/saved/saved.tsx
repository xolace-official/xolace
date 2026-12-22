import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { PressScale } from "@/components/shared/press-scale";
import { KitPile } from "@/components/support-kit/kit-pile";
import { KIT_PAGE } from "../../copy";
import { KIT_SHARE } from "../../share/copy";
import { MAKE_KIT } from "../copy";
import { type MakeKitState, useMakeKitScreen } from "../make-data";

const COPY = MAKE_KIT.saved;
const PILE = 112;

/** Shown only after a lighter check-in today: the kit's link, in the share sheet (#1240). */
function ShareOffer() {
	const { share } = useMakeKitScreen();
	return (
		<View
			className="gap-3 rounded-card bg-accent-wash p-4"
			testID="make-kit-share-offer"
		>
			<AppText variant="headline">{COPY.share.title}</AppText>
			<AppText color="muted" variant="callout">
				{COPY.share.body}
			</AppText>
			<PressScale
				accessibilityRole="button"
				accessibilityState={{ busy: share.busy, disabled: share.busy }}
				className="self-start rounded-full bg-surface px-4 py-2.5"
				disabled={share.busy}
				onPress={share.send}
				testID="make-kit-send-link"
			>
				<AppText color="accentInk" variant="callout" weight="semibold">
					{share.busy ? KIT_SHARE.getting : KIT_SHARE.send}
				</AppText>
			</PressScale>
		</View>
	);
}

/** After saving: where the kit went, and sharing on a lighter day only. */
export function Saved({
	saved,
}: {
	saved: Extract<MakeKitState, { phase: "saved" }>;
}) {
	const { actions } = useMakeKitScreen();
	return (
		<>
			<ScrollView
				contentContainerClassName="gap-6 px-gutter pt-6 pb-8"
				contentInsetAdjustmentBehavior="automatic"
				testID="make-kit-saved"
			>
				<View className="items-center gap-2">
					<KitPile coverKey={saved.kit.coverKey} size={PILE} />
					<AppText center className="mt-2" variant="headlineL">
						{saved.kit.name}
					</AppText>
					<AppText center color="muted" variant="callout">
						{`${COPY.title}. ${COPY.body}`}
					</AppText>
				</View>
				{saved.offerShare ? <ShareOffer /> : null}
				<AppText center color="subtle" variant="caption">
					{KIT_PAGE.disclaimer}
				</AppText>
			</ScrollView>
			<View className="gap-3 bg-background px-gutter pt-3 pb-safe-offset-3">
				<CtaButton label={COPY.open} onPress={actions.viewKit} />
				<PressScale
					accessibilityRole="button"
					className="items-center py-1"
					onPress={actions.done}
					testID="make-kit-done"
				>
					<AppText color="accentInk" variant="callout" weight="semibold">
						{COPY.done}
					</AppText>
				</PressScale>
			</View>
		</>
	);
}
