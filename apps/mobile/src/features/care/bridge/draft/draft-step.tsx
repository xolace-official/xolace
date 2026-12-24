import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { BackButton } from "@/components/shared/back-button";
import { CtaButton } from "@/components/shared/cta-button";
import { FluxFace } from "@/components/shared/flux-face";
import { useBridgeScreen } from "@/features/care/bridge/bridge-data";
import { recipientOf } from "@/features/care/bridge/bridge-model";
import { QuietButton } from "@/features/care/bridge/chrome/buttons";
import { DonePill } from "@/features/care/bridge/chrome/done-pill";
import { COPY } from "@/features/care/bridge/copy";
import { DraftCard } from "@/features/care/bridge/draft/draft-card";
import { DraftLoading } from "@/features/care/bridge/draft/draft-loading";
import { DraftNotice } from "@/features/care/bridge/draft/draft-notice";
import { playSoftPress } from "@/lib/haptics";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import {
	useKeyboardLift,
	useLiftStyle,
} from "@/lib/keyboard/use-keyboard-lift";

const FLUX_W = 44;
const FLUX_H = 56;
// The bar under the form, and room to see the line being typed over it.
const BAR_ROOM = 170;
const TITLE = { fontSize: 34, lineHeight: 38 } as const;

export function DraftStep() {
	const { state, actions } = useBridgeScreen();
	const { draft } = state;
	const name = recipientOf(state.recipient.name);
	const loading = draft.status === "loading";
	const liftStyle = useLiftStyle(useKeyboardLift());

	return (
		<View className="flex-1">
			<View className="h-14 flex-row items-center justify-between px-4">
				<BackButton
					haptic={playSoftPress}
					label={COPY.draft.back}
					onPress={actions.back}
				/>
				{draft.shared ? <DonePill onPress={actions.complete} /> : null}
				{draft.shared || loading ? null : (
					<FluxFace
						face="aside"
						height={FLUX_H}
						label={COPY.draft.mascot}
						width={FLUX_W}
					/>
				)}
			</View>
			{loading ? (
				<DraftLoading />
			) : (
				<>
					<KeyboardAwareScrollView
						bottomOffset={KEYBOARD_GAP + BAR_ROOM}
						className="flex-1"
						contentContainerClassName="gap-3.5 px-4 pt-3 pb-5"
						keyboardDismissMode="interactive"
						keyboardShouldPersistTaps="handled"
					>
						<View className="gap-2 px-1">
							<AppText accessibilityRole="header" style={TITLE} variant="title">
								{COPY.draft.title(name)}
							</AppText>
							<AppText color="muted" variant="callout">
								{COPY.draft.sub}
							</AppText>
						</View>
						<DraftNotice />
						<DraftCard />
					</KeyboardAwareScrollView>
					<Animated.View style={liftStyle}>
						<View className="gap-1.5 bg-background px-4 pt-2 pb-safe-or-4">
							<CtaButton
								haptic={playSoftPress}
								label={COPY.draft.share(name)}
								onPress={actions.share}
							/>
							<QuietButton label={COPY.draft.later} onPress={actions.dismiss} />
						</View>
					</Animated.View>
				</>
			)}
		</View>
	);
}
