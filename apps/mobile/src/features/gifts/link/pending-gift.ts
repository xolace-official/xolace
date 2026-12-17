import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	type GiftOpen,
	giftCodeFromLink,
	giftCodeFromReferrer,
	giftLinkRoute,
	type PendingGift,
	pendingGiftOpen,
} from "./gift-link-model";

type Stored = PendingGift & {
	/** Play's install referrer was read on this install (Android). */
	referrerRead: boolean;
};

const EMPTY: Stored = { code: null, promptDue: false, referrerRead: false };

const validStored = (stored: unknown): Partial<Stored> => {
	if (typeof stored !== "object" || stored === null) {
		return {};
	}
	const field = (key: keyof Stored) =>
		key in stored ? (stored as Record<typeof key, unknown>)[key] : undefined;
	const code = field("code");
	return {
		code: typeof code === "string" ? code : null,
		promptDue: field("promptDue") === true,
		referrerRead: field("referrerRead") === true,
	};
};

/**
 * A gift's code between the link (or the referrer, or a typed code) and the
 * claim sheet (#1027). On the device, not the account: whoever signs in on
 * it next claims it. Read synchronously, so `+native-intent` can keep a code
 * before the app has rendered.
 */
const usePendingGift = create<Stored>()(
	persist((): Stored => EMPTY, {
		merge: (stored, current) => ({ ...current, ...validStored(stored) }),
		name: "xolace-pending-gift",
		storage: createJSONStorage(() => zustandJSONStorage),
		version: 1,
	})
);

/**
 * Whether someone who can claim is in the app: the claim watcher is mounted
 * (signed in and onboarded). Not stored: every launch starts without.
 */
let canClaim = false;

export function setCanClaim(value: boolean) {
	canClaim = value;
}

/**
 * `+native-intent`: where an incoming link goes, keeping a gift's code for
 * later, or noting its claim sheet opens now. While the app lock holds
 * navigation, the code is kept too, and the watcher opens it after unlock.
 */
export function routeKeepingGiftCode(path: string, held = false): string {
	const route = giftLinkRoute(path, canClaim && !held);
	if (route.keep !== undefined) {
		keepGiftCode(route.keep);
	} else if (giftCodeFromLink(path) !== undefined) {
		noteGiftOpened();
	}
	return route.path;
}

/**
 * A gift's claim sheet opens now, for a link or a typed code: the newest
 * code, so an older kept code, the "Have a gift code?" prompt and a
 * referrer read still under way are dropped, and none opens after it.
 */
export function noteGiftOpened() {
	usePendingGift.setState({ code: null, promptDue: false, referrerRead: true });
}

/**
 * Keeps a code to claim once someone can; a newer code replaces an older
 * one. A link or a typed code is newer than Play's install referrer, so the
 * referrer counts as read: one still being read is dropped when it lands.
 */
export function keepGiftCode(code: string) {
	usePendingGift.setState({ code, referrerRead: true });
}

/** Has this install's Play referrer been read yet? */
export const referrerUnread = () => !usePendingGift.getState().referrerRead;

/**
 * Must the watcher wait for Play's install referrer before opening anything?
 * Android only, until it's read: a gift page's install then opens its claim
 * sheet first, never after "Have a gift code?" or a second time.
 */
export const awaitsReferrer = (os: string) =>
	os === "android" && referrerUnread();

/**
 * Notes Play's install referrer as read, keeping its gift's code. Ignored
 * once a link or a typed code came first (the newer intent), even one that
 * opened its claim sheet straight away and kept nothing.
 */
export function keepReferrerGift(referrer: string | null) {
	if (!referrerUnread()) {
		return;
	}
	usePendingGift.setState({
		code: giftCodeFromReferrer(referrer) ?? null,
		referrerRead: true,
	});
}

/** Onboarding is under way: ask "Have a gift code?" once it finishes. */
export function notePromptDue() {
	usePendingGift.setState({ promptDue: true });
}

/** What to open now that someone can claim; hands it over and forgets it. */
export function takePendingGift(): GiftOpen | null {
	const open = pendingGiftOpen(usePendingGift.getState());
	if (open !== null) {
		usePendingGift.setState({ code: null, promptDue: false });
	}
	return open;
}

/** The kept code, the prompt and the referrer read, so the watcher re-runs on each. */
export const usePendingGiftState = () =>
	usePendingGift(
		useShallow(({ code, promptDue, referrerRead }) => ({
			code,
			promptDue,
			referrerRead,
		}))
	);

/** Tests only. */
export function resetPendingGiftForTest() {
	canClaim = false;
	usePendingGift.setState(EMPTY);
}
