import { useEffect, useEffectEvent } from "react";
import { BackHandler, Platform } from "react-native";

export function useBackHandler(enabled: boolean, onBack: () => void): void {
	const back = useEffectEvent(onBack);

	// biome-ignore lint/plugin/no-unreasoned-effect: Android's hardwareBackPress listener while enabled.
	useEffect(() => {
		if (Platform.OS !== "android" || !enabled) {
			return;
		}

		const subscription = BackHandler.addEventListener(
			"hardwareBackPress",
			() => {
				back();
				return true;
			}
		);

		return () => subscription.remove();
	}, [enabled]);
}
