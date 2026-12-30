import { router, useNavigation } from "expo-router";
import { useEffect } from "react";
import { onceInFront } from "@/lib/age-ask";
import { LANDING } from "@/lib/landing";

/**
 * Leaves the check-in. Opened from Today or You it goes back there; opened
 * from the widget on a cold start (#953) nothing sits behind it, so it goes to
 * Today instead (`dismissTo` replaces when the landing isn't in the stack).
 */
export function leaveCheckIn() {
	if (router.canGoBack()) {
		router.back();
		return;
	}
	router.dismissTo(LANDING);
}

/** Once its card is gone. Never the screen a tapped notification has opened over it. */
export function useLeavesWhenGone(gone: boolean) {
	const navigation = useNavigation();
	// biome-ignore lint/plugin/no-unreasoned-effect: leaves the check-in (the router) when its card is gone.
	useEffect(() => {
		if (gone) {
			onceInFront(navigation, leaveCheckIn);
		}
	}, [gone, navigation]);
}
