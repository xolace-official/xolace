import { useIsFocused } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import type { SharedValue } from "react-native-reanimated";
import { useAboveFold, useTodayFrame } from "../today-frame";

/** On screen this long, it was seen: a flick past or a layout still settling isn't. */
const SEEN_AFTER_MS = 500;

/**
 * Calls `onSeen` once the Xolace+ line has stayed in sight: Today is in front and
 * has revealed itself, and `bottom`, the edge the line sits on, is clear of the
 * tab bar.
 */
export function useLineSeen(
	bottom: SharedValue<number>,
	onSeen: () => void
): void {
	const { waiting } = useTodayFrame();
	const inView = useAboveFold(bottom);
	const inSight = useIsFocused() && inView && !waiting;
	const tell = useEffectEvent(onSeen);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that tells the data hook the line was seen (PostHog, the device).
	useEffect(() => {
		if (!inSight) {
			return;
		}
		const id = setTimeout(tell, SEEN_AFTER_MS);
		return () => clearTimeout(id);
	}, [inSight]);
}
