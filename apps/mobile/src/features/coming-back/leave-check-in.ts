import { router } from "expo-router";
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
