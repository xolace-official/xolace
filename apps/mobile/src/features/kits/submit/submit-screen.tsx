import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Loading } from "@/components/shared/loading";
import { useHeaderOptions } from "@/lib/header-options";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { ShareCare } from "../share/share-care";
import { Consents } from "./agree/consents";
import { CreditFields } from "./agree/credit-fields";
import { Rules } from "./agree/rules";
import { Blocked } from "./blocked";
import { ChangeFirst } from "./change/change-first";
import { KIT_SUBMIT } from "./copy";
import { Preview } from "./preview";
import { useKitForShelf, useSubmitScreen } from "./submit-data";

/** Send, and under it what it still waits for. */
function SendBar() {
	const { actions } = useSubmitScreen();
	const { left, sending } = useKitForShelf();
	return (
		<View className="gap-2 bg-background px-gutter pt-3 pb-safe-offset-3">
			<CtaButton
				busy={sending}
				disabled={sending || left !== null}
				label={sending ? KIT_SUBMIT.sending : KIT_SUBMIT.send}
				onPress={actions.send}
				testID="kit-submit-send"
			/>
			{left ? (
				<AppText
					accessibilityLiveRegion="polite"
					center
					color="muted"
					testID="kit-submit-left"
					variant="footnote"
				>
					{left}
				</AppText>
			) : null}
		</View>
	);
}

/**
 * Shelf consent (#1244): what must change first, the name and campus to
 * show, everything that will be public, the rules in short and three consents. Its
 * taps never reach PostHog: they'd carry the kit's words, a name and a campus.
 */
export function SubmitScreen() {
	const { actions, care, state } = useSubmitScreen();
	const header = (
		<Stack.Screen
			options={{
				...useHeaderOptions("small"),
				title:
					state.phase === "ready" && state.start.update
						? KIT_SUBMIT.putUpdate
						: KIT_SUBMIT.put,
			}}
		/>
	);
	if (state.phase === "loading") {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				{header}
				<Loading>
					<ActivityIndicator />
				</Loading>
			</View>
		);
	}
	if (state.phase !== "ready") {
		return (
			<View className="flex-1 bg-background">
				{header}
				<Blocked state={state} />
			</View>
		);
	}
	return (
		<View className="flex-1 bg-background" {...NO_AUTOCAPTURE}>
			{header}
			<KeyboardAvoidingView
				automaticOffset
				behavior="padding"
				style={{ flex: 1 }}
			>
				<ScrollView
					contentContainerClassName="gap-8 px-gutter pt-4 pb-8"
					contentInsetAdjustmentBehavior="automatic"
					keyboardShouldPersistTaps="handled"
					pointerEvents={state.sending ? "none" : "auto"}
					testID="kit-submit"
				>
					<ChangeFirst />
					<CreditFields />
					<Preview />
					<Rules />
					<Consents />
				</ScrollView>
				<SendBar />
			</KeyboardAvoidingView>
			<ShareCare share={{ care, closeCare: actions.closeCare }} />
		</View>
	);
}
