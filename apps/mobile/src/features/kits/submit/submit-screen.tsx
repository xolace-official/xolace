import { Stack } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Loading } from "@/components/shared/loading";
import { useHeaderOptions } from "@/lib/header-options";
import { KeyboardForm } from "@/lib/keyboard/keyboard-form";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { ShareCare } from "../share/share-care";
import { BackOverSheet } from "../top/back-over-sheet";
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
		<>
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
		</>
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
		<>
			<Stack.Screen
				options={{
					...useHeaderOptions("small"),
					title:
						state.phase === "ready" && state.start.update
							? KIT_SUBMIT.putUpdate
							: KIT_SUBMIT.put,
				}}
			/>
			<BackOverSheet />
		</>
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
			<KeyboardForm
				contentClassName="gap-8 px-gutter pt-4 pb-8"
				footer={<SendBar />}
				footerClassName="gap-2"
				pointerEvents={state.sending ? "none" : "auto"}
				testID="kit-submit"
			>
				<ChangeFirst />
				<CreditFields />
				<Preview />
				<Rules />
				<Consents />
			</KeyboardForm>
			<ShareCare share={{ care, closeCare: actions.closeCare }} />
		</View>
	);
}
