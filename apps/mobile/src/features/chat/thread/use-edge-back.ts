import { useNavigation } from "expo-router";
import { useEffect } from "react";

/**
 * While `only`, a swipe goes back from the left edge alone: iOS 26 would take one from anywhere,
 * and a drag to the right on a message is a reply.
 */
export function useEdgeBack(only: boolean) {
	const navigation = useNavigation();
	// biome-ignore lint/plugin/no-unreasoned-effect: sets the native stack's swipe-back gesture (navigation options).
	useEffect(() => {
		navigation.setOptions({ fullScreenSwipeEnabled: only ? false : undefined });
	}, [navigation, only]);
}
