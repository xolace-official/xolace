import { Stack } from "expo-router";
import { ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { PressScale } from "@/components/shared/press-scale";
import { useHeaderOptions } from "@/lib/header-options";
import { MAKE_KIT } from "../copy";
import { KindIcon } from "../item/kind-icon";
import { MakeCare } from "../make-care";
import {
	type MakeKitState,
	useKitInHand,
	useMakeKitScreen,
} from "../make-data";
import {
	footerLine,
	inKit,
	type MakeStep,
	STEPS,
	stepReady,
	whatsMissing,
} from "../make-model";
import { NameStep } from "./name-step";
import { PickStep } from "./pick-step";
import { WhenStep } from "./when-step";
import { WordsStep } from "./words-step";

type Making = Extract<MakeKitState, { phase: "making" }>;

function StepBody({ making, step }: { making: Making; step: MakeStep }) {
	const { kit, needs } = making;
	switch (step) {
		case "pick":
			return <PickStep kit={kit} />;
		case "words":
			return <WordsStep kit={kit} />;
		case "name":
			return <NameStep kit={kit} />;
		default:
			return <WhenStep kit={kit} needs={needs} />;
	}
}

/** What's in the kit so far, and the way on. */
function StepFooter({ making, step }: { making: Making; step: MakeStep }) {
	const { actions } = useMakeKitScreen();
	const { kit, saving, walking } = making;
	const last = step === STEPS.at(-1);
	return (
		<View className="gap-3 border-separator border-t bg-background px-gutter pt-3 pb-safe-offset-3">
			{step === "pick" ? (
				<View className="flex-row items-center gap-1.5">
					{inKit(kit).map((item) => (
						<KindIcon item={item} key={item.key} />
					))}
				</View>
			) : null}
			{step === "pick" ? (
				<AppText color="muted" testID="make-kit-footer" variant="footnote">
					{footerLine(kit)}
				</AppText>
			) : null}
			<CtaButton
				disabled={!stepReady(kit, step)}
				label={walking && !last ? MAKE_KIT.steps.next : MAKE_KIT.done}
				onPress={() => actions.leaveStep(step)}
			/>
			{walking && whatsMissing(kit) === null ? (
				<PressScale
					accessibilityRole="button"
					className="items-center py-1"
					disabled={saving}
					onPress={actions.save}
				>
					<AppText color="accentInk" variant="callout" weight="semibold">
						{saving ? MAKE_KIT.overview.saving : MAKE_KIT.steps.saveNow}
					</AppText>
				</PressScale>
			) : null}
		</View>
	);
}

/** One of the four steps, opened from its card or walked through in order. */
export function StepScreen({ step }: { step: MakeStep }) {
	const making = useKitInHand();
	const header = (
		<Stack.Screen
			options={{
				...useHeaderOptions("small"),
				title: MAKE_KIT.steps[step].label,
			}}
		/>
	);
	if (!making) {
		return <View className="flex-1 bg-background">{header}</View>;
	}
	return (
		<View className="flex-1 bg-background">
			{header}
			<KeyboardAvoidingView
				automaticOffset
				behavior="padding"
				style={{ flex: 1 }}
			>
				<ScrollView
					contentContainerClassName="gap-5 px-gutter pt-4 pb-10"
					contentInsetAdjustmentBehavior="automatic"
					keyboardShouldPersistTaps="handled"
					testID={`make-kit-step-${step}`}
				>
					<StepBody making={making} step={step} />
				</ScrollView>
				<StepFooter making={making} step={step} />
			</KeyboardAvoidingView>
			<MakeCare />
		</View>
	);
}
