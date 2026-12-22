import { ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { MAKE_KIT } from "../copy";
import { type MakeKitState, useMakeKitScreen } from "../make-data";
import { stepReady } from "../make-model";
import { WhenStep } from "./when-step";

/** From scratch (#1239): when it's for, then Xolace picks what fits. */
export function StartScreen({
	starting,
}: {
	starting: Extract<MakeKitState, { phase: "starting" }>;
}) {
	const { actions } = useMakeKitScreen();
	const { kit, needs } = starting;
	return (
		<KeyboardAvoidingView
			automaticOffset
			behavior="padding"
			style={{ flex: 1 }}
		>
			<ScrollView
				contentContainerClassName="gap-5 px-gutter pt-4 pb-10"
				contentInsetAdjustmentBehavior="automatic"
				keyboardShouldPersistTaps="handled"
				testID="make-kit-start"
			>
				<WhenStep kit={kit} needs={needs} />
			</ScrollView>
			<View className="gap-3 border-separator border-t bg-background px-gutter pt-3 pb-safe-offset-3">
				<AppText center color="muted" variant="footnote">
					{MAKE_KIT.start.line}
				</AppText>
				<CtaButton
					disabled={!stepReady(kit, "when")}
					label={MAKE_KIT.start.next}
					onPress={actions.askForPicks}
				/>
			</View>
		</KeyboardAvoidingView>
	);
}
