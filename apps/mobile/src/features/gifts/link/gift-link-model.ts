import { normalizeGiftCode } from "@xolace/backend/shared";

/**
 * Gift links (#1027): `https://www.xolaceinc.com/gift/<code>`, the site's
 * gift page, which opens the app when it's installed (Universal Links / App
 * Links, `app.config.ts`). The same path on the app's scheme works too.
 */
// Both hosts are associated with the app; the site redirects the bare one.
const SITE_ORIGIN = /^https:\/\/(?:www\.)?xolaceinc\.com(?=[/?#]|$)/i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const WEB_LINK = /^https?:/i;
const GIFT_PATH = /^\/?gift\/([^/?#]+)\/?(?:[?#].*)?$/;

const decoded = (part: string) => {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
};

/** The gift code an incoming link carries, normalized; undefined for any other link. */
export function giftCodeFromLink(path: string): string | undefined {
	// A web link to any other site is never a gift's.
	if (WEB_LINK.test(path) && !SITE_ORIGIN.test(path)) {
		return;
	}
	const rest = SITE_ORIGIN.test(path)
		? path.replace(SITE_ORIGIN, "")
		: path.replace(ANY_SCHEME, "");
	const match = GIFT_PATH.exec(rest);
	return match ? normalizeGiftCode(decoded(match[1])) : undefined;
}

/** `gift_<code>`, alone or as one campaign parameter's value. */
const REFERRER_GIFT = /(?:^|[&=?\s])gift_([a-z0-9-]+)(?=$|[&\s])/i;

/**
 * The gift code in Play's install referrer (Android, #1027): the site's store
 * button passes `referrer=gift_<code>`, so an install from a gift page knows
 * its gift. Undefined for an organic install or any other campaign.
 */
export function giftCodeFromReferrer(
	referrer: string | null | undefined
): string | undefined {
	const match = REFERRER_GIFT.exec(decoded(referrer ?? ""));
	return match ? normalizeGiftCode(match[1]) : undefined;
}

/** Where `+native-intent` sends an incoming link, and a code to keep for later. */
export interface GiftLinkRoute {
	keep?: string;
	path: string;
}

/**
 * A gift link opens the claim sheet when someone who can claim is in the app
 * (signed in and onboarded: the claim watcher is mounted). Otherwise the
 * code is kept on the device and the link opens the app's start, so sign-in,
 * signup and onboarding run first; the watcher opens the sheet after them.
 * Every other link passes untouched.
 */
export function giftLinkRoute(path: string, canClaim: boolean): GiftLinkRoute {
	const code = giftCodeFromLink(path);
	if (code === undefined) {
		return { path };
	}
	return canClaim ? { path: `/gift/${code}` } : { keep: code, path: "/" };
}

/** What this device holds for a gift, between a link and a claim. */
export interface PendingGift {
	code: string | null;
	promptDue: boolean;
}

export type GiftOpen = { kind: "claim"; code: string } | { kind: "prompt" };

/**
 * What the claim watcher opens once someone can claim: the claim sheet for a
 * kept code, else the "Have a gift code?" prompt once onboarding just
 * finished, else nothing.
 */
export function pendingGiftOpen({
	code,
	promptDue,
}: PendingGift): GiftOpen | null {
	if (code !== null) {
		return { code, kind: "claim" };
	}
	return promptDue ? { kind: "prompt" } : null;
}
