import { useObserve } from "expo-observe";
import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { useFeedbackShake } from "@/features/feedback/shake/use-feedback-shake";
import { ReflectData, useReflect } from "@/features/reflect/reflect-data";
import { ReflectScreen } from "@/features/reflect/reflect-screen";
import { useReminded } from "@/features/reflect/session/use-reminded";
import { useFullContext } from "@/lib/convex/use-full-context";

export default function ReflectRoute() {
	const { kept } = useLocalSearchParams<{ kept?: string }>();
	useReminded(kept);
	return (
		<ReflectData>
			<View className="flex-1">
				<ReflectScreen />
				<ReflectShake />
				<ReflectReady />
			</View>
		</ReflectData>
	);
}

function ReflectShake() {
	const { stage, error } = useReflect().state;
	const busy = stage === "write" || (stage === "wait" && error === null);
	useFeedbackShake({ enabled: !busy });
	return null;
}

function ReflectReady() {
	const fullContext = useFullContext();
	const { markInteractive } = useObserve();
	const profileLoaded = Boolean(fullContext?.profile);
	// biome-ignore lint/plugin/no-unreasoned-effect: marks the screen interactive for the observability timer once the profile has loaded.
	useEffect(() => {
		if (profileLoaded) {
			markInteractive();
		}
	}, [profileLoaded, markInteractive]);
	return null;
}
