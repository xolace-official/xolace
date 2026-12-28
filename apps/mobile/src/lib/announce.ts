import { AccessibilityInfo } from "react-native";

let quiet = false;

/**
 * Says something to VoiceOver or TalkBack: now, or with `queue` after what's being read. `queue`
 * works on iOS only. React Native drops it on Android, where this can cut off what TalkBack is
 * reading, so a screen with another over it (crisis help above all) waits until it is in front.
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

/**
 * The one exception to the quiet: crisis help opened from the lock screen draws above the
 * cover, so what it says (a line that couldn't open) is about the screen in front of them.
 * Only crisis help's data hook calls it (`announce.test.ts`).
 */
export function announceAboveLock(message: string) {
	AccessibilityInfo.announceForAccessibility(message);
}
