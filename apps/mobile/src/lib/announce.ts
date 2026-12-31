import { AccessibilityInfo } from "react-native";
import { isStillSignedIn, signedInNow } from "./signed-in";

let quiet = false;

/** Crisis help in front of them now: more than one while one opens over another. */
const helps = new Set<symbol>();
/** Said while help was open, and to whom. */
let waiting: { message: string; to: ReturnType<typeof signedInNow> }[] = [];
let speaking: ReturnType<typeof setTimeout> | undefined;
/** Past the way back from help, when the screen reader moves by itself and would cut a line off. */
const BACK_MS = 1000;
const ENDED = /[.!?…]$/;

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
	if (waiting.length > 0 && helps.size === 0) {
		// They have just closed help. On its own, one of the two would cut the other off.
		wait(message);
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
	sayWhatWaited();
}

/**
 * For what can come late, about something they did before: a refused send, a toast. While crisis
 * help is in front of them it waits, since on Android it would cut off a crisis line being read,
 * and once they are back all of it is said in one go.
 */
export function announceAfterHelp(message: string) {
	if (helps.size > 0) {
		wait(message);
	} else {
		announce(message);
	}
}

/** Crisis help is in front of them, until the function it gives back is called (`use-holds-for-help.ts`). */
export function holdForHelp(): () => void {
	const help = Symbol("help");
	helps.add(help);
	sayWhatWaited();
	return () => {
		helps.delete(help);
		sayWhatWaited();
	};
}

const wait = (message: string) => {
	waiting.push({ message, to: signedInNow() });
};

/** Once neither help nor the app lock is over the app. */
function sayWhatWaited() {
	clearTimeout(speaking);
	if (waiting.length === 0 || helps.size > 0 || quiet) {
		return;
	}
	speaking = setTimeout(() => {
		const lines = waiting
			.filter(({ to }) => isStillSignedIn(to))
			.map(({ message }) => (ENDED.test(message) ? message : `${message}.`));
		waiting = [];
		if (lines.length > 0) {
			announce(lines.join(" "), { queue: true });
		}
	}, BACK_MS);
}

/**
 * The one exception to the quiet: crisis help opened from the lock screen draws above the
 * cover, so what it says (a line that couldn't open) is about the screen in front of them.
 * Only crisis help's data hook calls it (`announce.test.ts`).
 */
export function announceAboveLock(message: string) {
	AccessibilityInfo.announceForAccessibility(message);
}
