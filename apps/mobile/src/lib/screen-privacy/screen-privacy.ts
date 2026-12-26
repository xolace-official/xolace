import { captureException } from "@sentry/react-native";
import {
	allowScreenCaptureAsync,
	disableAppSwitcherProtectionAsync,
	enableAppSwitcherProtectionAsync,
	preventScreenCaptureAsync,
} from "expo-screen-capture";
import { Platform } from "react-native";
import type { OnShow } from "@/lib/screen-privacy/private-screens";

/**
 * What the app lock allows (`AppLockView`): blocks only while it's on and unlocked, so
 * nothing is blocked while it's off or still being read, and crisis help in the cover can
 * be captured; the app switcher's blur whenever it's on.
 */
export interface LockPrivacy {
	readonly blocksCapture: boolean;
	readonly blursSwitcher: boolean;
}

const KEY_PREFIX = "xolace.private.";
/** iOS's strongest blur: the app switcher shows shapes, never words. */
const FULL_BLUR = 1;

/**
 * How long a screen that left keeps its block: the state drops it as its pop starts, while
 * it is still sliding out. Longer than a native stack's transition on either platform.
 */
const SLIDE_OUT_MS = 600;

let shown: OnShow = { allowedOnShow: false, keys: [] };
let lock: LockPrivacy = { blocksCapture: false, blursSwitcher: false };
/**
 * Screens holding a block now, each by the call that took it: a late failure of an older
 * call for the same screen must not drop the block taken again since.
 * expo-screen-capture's keys are a set, not counted.
 */
const held = new Map<string, object>();
/** Screens that left while the lock still blocks, keeping their block as they slide out. */
const leaving = new Map<string, ReturnType<typeof setTimeout>>();
let blurred = false;

/**
 * The private screens on show, by route key (`privateScreensShown`), from the layout of the
 * signed-in app or of the chats saved on this phone. Each holds its own key, so one leaving never lets go of another.
 */
export function showPrivateScreens(onShow: OnShow) {
	shown = onShow;
	sync();
}

/**
 * Follows the app lock. Called the moment a return locks, before the cover renders: an
 * Android cover is a Modal, whose window copies the app's `FLAG_SECURE` only when it opens.
 * The lock follows every app state change, so a block that failed is tried again on each
 * return to the app.
 */
export function followLock(privacy: LockPrivacy) {
	lock = privacy;
	sync();
}

const report = (op: string) => (error: unknown) => {
	captureException(error, { tags: { area: "app-lock", op } });
};

/**
 * Not awaited: a navigation or a lock change can't wait on native, and the next change
 * starts from `held` and `blurred`, which a failure puts back. A screen that left lets go
 * once it has slid away. The lock covering or turning off lets go of everything at once,
 * and so does an `allowed` screen coming on show: crisis help is capturable from its
 * first frame.
 */
function sync() {
	const wanted = lock.blocksCapture ? shown.keys : [];
	const atOnce = !lock.blocksCapture || shown.allowedOnShow;
	// The next screen's block starts before the last one's ends, so nothing slips between.
	for (const key of wanted) {
		stopLeaving(key);
		if (!held.has(key)) {
			block(key);
		}
	}
	for (const key of [...held.keys()]) {
		if (wanted.includes(key)) {
			continue;
		}
		if (atOnce) {
			stopLeaving(key);
			release(key);
		} else if (!leaving.has(key)) {
			leaving.set(
				key,
				setTimeout(() => {
					leaving.delete(key);
					release(key);
				}, SLIDE_OUT_MS)
			);
		}
	}
	syncBlur(lock.blursSwitcher);
}

function block(key: string) {
	const call = {};
	held.set(key, call);
	preventScreenCaptureAsync(KEY_PREFIX + key).catch((error: unknown) => {
		// No key window yet (iOS): the next change tries again.
		if (held.get(key) === call) {
			held.delete(key);
		}
		report("block-capture")(error);
	});
}

function release(key: string) {
	if (!held.delete(key)) {
		return;
	}
	allowScreenCaptureAsync(KEY_PREFIX + key).catch(report("allow-capture"));
}

function stopLeaving(key: string) {
	clearTimeout(leaving.get(key));
	leaving.delete(key);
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
		report(want ? "blur-switcher" : "clear-blur")(error);
	});
}
