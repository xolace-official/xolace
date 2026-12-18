import { Accelerometer } from "expo-sensors";
import { useEffect, useEffectEvent } from "react";
import { Platform } from "react-native";
import { createShakeDetector } from "./shake-detector";

const SAMPLE_INTERVAL_MS = 25;

interface Options {
	enabled: boolean;
	onShake: () => void;
}

export const useShakeToOpen = ({ enabled, onShake }: Options) => {
	const shaken = useEffectEvent(() => onShake());

	// biome-ignore lint/plugin/no-unreasoned-effect: listens to the accelerometer for a shake while enabled.
	useEffect(() => {
		if (!enabled || Platform.OS === "web") {
			return;
		}

		let cancelled = false;
		const detect = createShakeDetector();
		let subscription: ReturnType<typeof Accelerometer.addListener> | null =
			null;

		Accelerometer.isAvailableAsync().then((available) => {
			if (!available || cancelled) {
				return;
			}
			Accelerometer.setUpdateInterval(SAMPLE_INTERVAL_MS);
			subscription = Accelerometer.addListener((sample) => {
				if (detect(sample, Date.now())) {
					shaken();
				}
			});
		});

		return () => {
			cancelled = true;
			subscription?.remove();
		};
	}, [enabled]);
};
