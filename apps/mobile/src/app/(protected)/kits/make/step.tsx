import { useLocalSearchParams } from "expo-router";
import { stepFrom } from "@/features/kits/make/make-model";
import { StepScreen } from "@/features/kits/make/steps/step-screen";

export default function MakeKitStepRoute() {
	const { step } = useLocalSearchParams<{ step?: string }>();
	return <StepScreen step={stepFrom(step)} />;
}
