import {
	allowScreenCaptureAsync,
	disableAppSwitcherProtectionAsync,
	enableAppSwitcherProtectionAsync,
	preventScreenCaptureAsync,
} from "expo-screen-capture";
import { Platform } from "react-native";

/**
 * What the app lock allows (`AppLockView`): blocks only while it's on and unlocked, so
 * nothing is blocked while it's off or still being read, and crisis help in the cover can
 * be captured; the app switcher's blur whenever it's on.
 */
export type LockPrivacy = {
	readonly blocksCapture: boolean;
	readonly blursSwitcher: boolean;
};

const KEY = "xolace.private.";
/** iOS's strongest blur: the app switcher shows shapes, never words. */
const FULL_BLUR = 1;

let shown: readonly string[] = [];
let lock: LockPrivacy = { blocksCapture: false, blursSwitcher: false };
/** Screens holding a block now. expo-screen-capture's keys are a set, not counted. */
const held = new Set<string>();
let blurred = false;

/**
 * The private screens on show, by route key (`privateScreensShown`), from the signed-in
 * app's layout. Each holds its own key, so one leaving never lets go of another.
 */
export function showPrivateScreens(keys: readonly string[]) {
	shown = keys;
	sync();
}

/**
 * Follows the app lock. Called the moment a return locks, before the cover renders: an
 * Android cover is a Modal, whose window copies the app's `FLAG_SECURE` only when it opens.
 */
export function followLock(privacy: LockPrivacy) {
	lock = privacy;
	sync();
}

const failed = (what: string) => (error: unknown) => {
	console.error(`[screen-privacy] couldn't ${what}:`, error);
};

function sync() {
	const wanted = lock.blocksCapture ? shown : [];
	// The next screen's block starts before the last one's ends, so nothing slips between.
	for (const key of wanted) {
		if (!held.has(key)) {
			held.add(key);
			preventScreenCaptureAsync(KEY + key).catch((error: unknown) => {
				// No key window yet (iOS): the next change tries again.
				held.delete(key);
				failed(`block ${key}`)(error);
			});
		}
	}
	for (const key of [...held]) {
		if (!wanted.includes(key)) {
			held.delete(key);
			allowScreenCaptureAsync(KEY + key).catch(failed(`let go of ${key}`));
		}
	}
	syncBlur(lock.blursSwitcher);
}

/** Android has no blur of its own: its blocks also hide the recents preview. */
function syncBlur(want: boolean) {
	if (Platform.OS !== "ios" || want === blurred) {
		return;
	}
	blurred = want;
	const change = want
		? enableAppSwitcherProtectionAsync(FULL_BLUR)
		: disableAppSwitcherProtectionAsync();
	change.catch((error: unknown) => {
		if (blurred === want) {
			blurred = !want;
		}
		failed(want ? "blur the app switcher" : "clear the blur")(error);
	});
}
