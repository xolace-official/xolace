import * as Sentry from "@sentry/react-native";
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

const KEY_PREFIX = "xolace.private.";
/** iOS's strongest blur: the app switcher shows shapes, never words. */
const FULL_BLUR = 1;

let shown: readonly string[] = [];
let lock: LockPrivacy = { blocksCapture: false, blursSwitcher: false };
/**
 * Screens holding a block now, each by the call that took it: a late failure of an older
 * call for the same screen must not drop the block taken again since.
 * expo-screen-capture's keys are a set, not counted.
 */
const held = new Map<string, object>();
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

const report = (op: string) => (error: unknown) => {
	Sentry.captureException(error, { tags: { area: "app-lock", op } });
};

/**
 * Not awaited: a navigation or a lock change can't wait on native, and the next change
 * starts from `held` and `blurred`, which a failure puts back.
 */
function sync() {
	const wanted = lock.blocksCapture ? shown : [];
	// The next screen's block starts before the last one's ends, so nothing slips between.
	for (const key of wanted) {
		if (!held.has(key)) {
			block(key);
		}
	}
	for (const key of [...held.keys()]) {
		if (!wanted.includes(key)) {
			held.delete(key);
			void allowScreenCaptureAsync(KEY_PREFIX + key).catch(
				report("allow-capture")
			);
		}
	}
	syncBlur(lock.blursSwitcher);
}

function block(key: string) {
	const call = {};
	held.set(key, call);
	void preventScreenCaptureAsync(KEY_PREFIX + key).catch((error: unknown) => {
		// No key window yet (iOS): the next change tries again.
		if (held.get(key) === call) {
			held.delete(key);
		}
		report("block-capture")(error);
	});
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
	void change.catch((error: unknown) => {
		if (blurred === want) {
			blurred = !want;
		}
		report(want ? "blur-switcher" : "clear-blur")(error);
	});
}
