import { AccessibilityInfo } from "react-native";

let quiet = false;

/**
 * Says something to VoiceOver or TalkBack: now, or with `queue` after what's being read.
 * The only caller of AccessibilityInfo's announcements, so the app lock can quiet them all.
 */
export function announce(message: string, options?: { queue: boolean }) {
	if (quiet) {
		return;
	}
	if (options) {
		AccessibilityInfo.announceForAccessibilityWithOptions(message, options);
	} else {
		AccessibilityInfo.announceForAccessibility(message);
	}
}

/**
 * While the app lock's cover is up, nothing beneath it speaks (a live Talk's turns, a
 * letter's state). What's said then is dropped, not held: read out after unlocking it
 * would be stale.
 */
export function quietAnnouncements(next: boolean) {
	quiet = next;
}
